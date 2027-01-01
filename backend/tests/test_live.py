"""Integration tests for real routes and data isolation; test values never seed the app."""
import json
import tempfile
import time
import unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from live_app import create_app,Sample
from live_store import day_of
from live_gateway import Outbox,normalize_api,normalize_plc

PASSWORD="test-only-strong-password"

def sample(id,ts,state="RUNNING",**extras):
    return {"type":"sample","source":"plc","id":id,"timestamp":datetime.fromtimestamp(ts,timezone.utc).isoformat(),"state":state,**extras}

class LiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.app=create_app(Path(self.tmp.name)/"db.sqlite","testadmin",PASSWORD)
        self.context=TestClient(self.app)
        self.client=self.context.__enter__()
        self.token=self.login("testadmin")
        self.auth={"Authorization":"Bearer "+self.token}
    def tearDown(self):
        self.context.__exit__(None,None,None);self.tmp.cleanup()
    def login(self,name,password=PASSWORD):
        r=self.client.post("/api/auth/login",json={"username":name,"password":password})
        self.assertEqual(r.status_code,200,r.text)
        return r.json()["token"]
    def register(self,kind,payload):
        r=self.client.post("/api/admin/approvals",headers=self.auth,json={"kind":kind,"payload":payload})
        self.assertEqual(r.status_code,201,r.text)
        req_id=r.json()["request"]["id"]
        review=self.client.post("/api/admin/approvals/"+req_id+"/review",
                                headers=self.auth,json={"decision":"approve","note":"Verified test request"})
        self.assertEqual(review.status_code,200,review.text)
        return review.json()
    def add_plant(self,pid):
        self.register("plant",{"id":pid,"name":pid,"client":"Test facility"})
    def add_machine(self,pid,mid="m1",source="plc"):
        result=self.register("machine",{"plant_id":pid,"id":mid,"name":mid,
            "type":"Crusher","camera_id":"camera1","source":source})
        return {"X-Plant-ID":pid,"X-Machine-ID":mid,"X-Ingest-Key":result["ingest_key"]}
    def add_operator(self,pid):
        self.register("user",{"username":"operator1","password":PASSWORD,
            "role":"operator","plant_id":pid})
        return {"Authorization":"Bearer "+self.login("operator1")}
    def live(self,headers=None):
        r=self.client.get("/api/live",headers=headers or self.auth)
        self.assertEqual(r.status_code,200,r.text);return r.json()
    def ws_sample(self,ws,packet):
        ws.send_json(packet);return ws.receive_json()

    def test_profile_updates_and_permanent_deletion_are_server_persisted(self):
        before=self.client.get("/api/auth/profile",headers=self.auth)
        self.assertEqual(before.status_code,200,before.text)
        result=self.client.put("/api/auth/profile",headers=self.auth,json={
            "display_name":"Admin Example","email":"admin@example.com","phone":"1234567890"})
        self.assertEqual(result.status_code,200,result.text)
        self.assertEqual(self.client.get("/api/auth/profile",headers=self.auth).json()["display_name"],"Admin Example")
        self.assertEqual(self.client.delete("/api/admin/users/testadmin",headers=self.auth).status_code,400)
        self.add_plant("p1")
        auth=self.add_operator("p1")
        self.assertEqual(self.client.delete("/api/admin/users/operator1",headers=auth).status_code,403)
        self.assertEqual(self.client.delete("/api/admin/users/operator1",headers=self.auth).status_code,200)
        self.assertEqual(self.client.get("/api/auth/me",headers=auth).status_code,401)
        self.assertFalse(any(u["username"]=="operator1" for u in self.client.get("/api/admin/users",headers=self.auth).json()["users"]))
        events=self.client.get("/api/admin/activity",headers=self.auth)
        self.assertEqual(events.status_code,200)
        self.assertTrue(any(e["action"]=="user.delete" and e["target"]=="operator1" for e in events.json()["events"]))

    def test_user_password_boundary_eight_characters(self):
        self.add_plant("passwordplant")
        self.register("user",{"username":"eightpass","password":"abcdefgh",
            "role":"operator","plant_id":"passwordplant"})
        invalid = self.client.post("/api/admin/approvals", headers=self.auth, json={
            "kind":"user","payload":{"username":"sevenpass","password":"abcdefg",
            "role":"operator","plant_id":"passwordplant"}})
        self.assertEqual(invalid.status_code, 422, invalid.text)
        self.login("eightpass", "abcdefgh")

    def test_empty_registry_requires_auth_no_demo_seed(self):
        self.assertEqual(self.client.get("/api/live").status_code,401)
        self.assertEqual(self.client.post("/api/auth/login",content="x"*262145).status_code,413)
        self.assertEqual(self.live()["plants"],[])
        self.assertEqual(self.live()["alerts"],[])
        self.assertEqual(self.client.get("/api/admin/users",headers=self.auth).json()["users"][0]["username"],"testadmin")
        self.add_plant("p1");self.add_machine("p1")
        m=self.live()["plants"][0]["machines"][0]
        self.assertEqual(m["state"],"UNKNOWN");self.assertIsNone(m["production"]);self.assertIsNone(m["runtime"])
        self.assertNotIn("key_hash",m)
    def test_plc_ack_duplicate_history_and_camera_scope(self):
        self.add_plant("p1");self.add_plant("p2")
        key=self.add_machine("p1");self.add_machine("p2")
        t=time.time()-6
        packet=sample("s1",t,tonnes_total=100,hz=42,amps=100,alerts=[{"id":"a","text":"Test event","severity":"Warning"}])
        with self.client.websocket_connect("/ws/pc",headers=key) as w:
            self.assertEqual(self.ws_sample(w,packet)["result"],"stored")
            self.assertEqual(self.ws_sample(w,packet)["result"],"duplicate")
            self.assertEqual(self.ws_sample(w,{**packet,"hz":30})["status"],"rejected")
            self.assertEqual(self.ws_sample(w,sample("s2",t+2,tonnes_total=103))["status"],"ack")
            self.assertEqual(self.ws_sample(w,sample("s3",t+4,"STOPPED",tonnes_total=103))["result"],"stored")
            self.assertEqual(self.ws_sample(w,sample("old",t+1,tonnes_total=102))["status"],"rejected")
            frame=b"\xff\xd8test\xff\xd9"
            w.send_bytes(frame);self.assertEqual(w.receive_json()["status"],"camera_ack")
            self.assertEqual(self.client.get("/api/camera/p1/m1/frame",headers=self.auth).content,frame)
            self.assertEqual(self.client.get("/api/camera/p2/m1/frame",headers=self.auth).status_code,404)
            with self.client.websocket_connect("/ws/camera/p1/m1") as cv:
                cv.send_json({"token":self.token});self.assertEqual(cv.receive_json(),{"online":True});self.assertEqual(cv.receive_bytes(),frame)
            m=self.live()["plants"][0]["machines"][0]
            self.assertEqual(m["state"],"STOPPED")
            self.assertEqual(m["production"],3);self.assertEqual(m["runtime"],"00:00:04")
            self.assertEqual(m["alertCount"],2)
            r=self.client.get("/api/reports",params={"start":day_of(t),"end":day_of(t),"plant_id":"p1","machine_id":"m1"},headers=self.auth)
            self.assertEqual(r.status_code,200,r.text);self.assertEqual(r.json()["plants"][0]["machines"][0]["production"],3)
        self.assertEqual(self.client.get("/api/camera/p1/m1/frame",headers=self.auth).status_code,404)
    def test_operator_isolation_and_revocation(self):
        self.add_plant("p1");self.add_plant("p2")
        self.add_machine("p1");k2=self.add_machine("p2")
        operator=self.add_operator("p1")
        self.assertEqual([p["id"] for p in self.live(operator)["plants"]],["p1"])
        self.assertEqual(self.client.get("/api/admin/users",headers=operator).status_code,403)
        today=day_of(time.time())
        self.assertEqual(self.client.get("/api/reports",params={"start":today,"end":today,"plant_id":"p2"},headers=operator).status_code,403)
        self.assertEqual(self.client.get("/api/camera/p2/m1/frame",headers=operator).status_code,403)
        with self.assertRaises(WebSocketDisconnect):
            with self.client.websocket_connect("/ws/pc",headers={**k2,"X-Plant-ID":"p1"}):pass
        with self.client.websocket_connect("/ws/app") as ws:
            ws.send_json({"token":operator["Authorization"][7:]})
            snap=ws.receive_json();self.assertEqual([p["id"] for p in snap["data"]["plants"]],["p1"])
            self.assertEqual(self.client.patch("/api/admin/users/operator1",headers=self.auth,json={"active":False}).status_code,200)
            with self.assertRaises(WebSocketDisconnect) as ctx:ws.receive_json()
            self.assertEqual(ctx.exception.code,4401)
        self.assertEqual(self.client.get("/api/live",headers=operator).status_code,401)
    def test_api_daily_counters_and_stale_machine(self):
        self.add_plant("p1");key=self.add_machine("p1",source="api")
        t=time.time()-45
        with self.client.websocket_connect("/ws/pc",headers=key) as ws:
            self.assertEqual(self.ws_sample(ws,sample("a1",t,source="api",daily_production_t=200,daily_runtime_s=3600))["status"],"ack")
            self.assertEqual(self.ws_sample(ws,sample("a2",t+2,source="api",daily_production_t=220,daily_runtime_s=3700))["status"],"ack")
            self.assertEqual(self.ws_sample(ws,sample("a3",t+4,tonnes_total=1000))["status"],"rejected")
        m=self.live()["plants"][0]["machines"][0]
        self.assertEqual(m["state"],"UNKNOWN")
        self.assertIsNone(m["hz"]);self.assertEqual(m["production"],220);self.assertEqual(m["runtime"],"01:01:40")
    def test_gap_reset_and_unavailable_production_not_invented(self):
        self.add_plant("p1");key=self.add_machine("p1")
        t=time.time()-100
        with self.client.websocket_connect("/ws/pc",headers=key) as ws:
            for p in (sample("s1",t,tonnes_total=100),sample("s2",t+40,tonnes_total=150),sample("s3",t+42,tonnes_total=1)):
                self.assertEqual(self.ws_sample(ws,p)["status"],"ack")
        m=self.live()["plants"][0]["machines"][0]
        self.assertEqual(m["runtime"],"00:00:02");self.assertIsNone(m["production"])
    def test_location_persist_key_rotate_and_logout(self):
        self.add_plant("p1");key=self.add_machine("p1");operator=self.add_operator("p1")
        body={"location":{"latitude":12.3,"longitude":79.2,"label":"test pin","source":"manual"}}
        self.assertEqual(self.client.put("/api/admin/plants/p1/location",headers=operator,json=body).status_code,403)
        self.assertEqual(self.client.put("/api/admin/plants/p1/location",headers=self.auth,json=body).status_code,200)
        self.assertEqual(self.live(operator)["plants"][0]["location"]["latitude"],12.3)
        self.assertEqual(self.client.put("/api/admin/plants/p1/location",headers=self.auth,json={"location":{"latitude":200,"longitude":0}}).status_code,422)
        new=self.client.post("/api/admin/plants/p1/machines/m1/rotate-key",headers=self.auth)
        self.assertEqual(new.status_code,200);self.assertNotEqual(new.json()["ingest_key"],key["X-Ingest-Key"])
        with self.assertRaises(WebSocketDisconnect):
            with self.client.websocket_connect("/ws/pc",headers=key):pass
        self.assertEqual(self.client.post("/api/auth/logout",headers=operator).status_code,200)
        self.assertEqual(self.client.get("/api/live",headers=operator).status_code,401)
    def test_validation_and_report_range(self):
        self.add_plant("p1");key=self.add_machine("p1")
        self.assertEqual(self.client.post("/api/admin/plants",headers=self.auth,json={"id":"../bad","name":"n","client":"c"}).status_code,422)
        self.assertEqual(self.client.get("/api/reports",headers=self.auth,params={"start":"2020-01-01","end":"2026-01-01"}).status_code,400)
        self.assertEqual(self.client.get("/api/reports",headers=self.auth,params={"start":day_of(time.time()),"end":day_of(time.time()),"machine_id":"m1"}).status_code,400)
        with self.client.websocket_connect("/ws/pc",headers=key) as ws:
            self.assertEqual(self.ws_sample(ws,sample("invalid",time.time(),hz=-5))["status"],"rejected")
            self.assertEqual(self.ws_sample(ws,sample("future",time.time()+1000))["status"],"rejected")
            ws.send_bytes(b"invalid");self.assertEqual(ws.receive_json()["status"],"error")

class GatewayTests(unittest.TestCase):
    def test_normalization(self):
        reading=normalize_plc({"running":True,"hz":38,"amps":20,"tonnes_total":123,"mode":"AUTO"})
        self.assertEqual(reading["state"],"RUNNING");Sample.model_validate(reading)
        self.assertEqual(normalize_plc({})["state"],"UNKNOWN")
        source={"connection":{"online":True},"crusher":{"status":"RUNNING","motorCurrentA":50},"vfd":{"outputHz":35,"mode":"AUTO"}}
        a=normalize_api(source,{"runtimeAvailable":True,"runtimeSec":400,"productionAvailable":False,"outputT":999},day_counters=True)
        self.assertEqual(a["state"],"RUNNING");self.assertEqual(a["daily_runtime_s"],400);self.assertIsNone(a["daily_production_t"]);Sample.model_validate(a)
        self.assertNotIn("daily_runtime_s",normalize_api(source,{"runtimeAvailable":True,"runtimeSec":400}))
        source["connection"]["online"]=False
        b=normalize_api(source);self.assertEqual(b["state"],"UNKNOWN");self.assertNotIn("hz",b)
    def test_outbox_survives_restart_and_only_ack_deletes(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"queue.db"
            box=Outbox(p,"p1/m1/plc");a=normalize_plc({"running":True});b=normalize_plc({"running":False})
            box.add(a);box.add(b)
            restored=Outbox(p,"p1/m1/plc");self.assertEqual([i for i,_ in restored.batch()],[a["id"],b["id"]])
            with self.assertRaises(RuntimeError):Outbox(p,"p2/m1/plc")
            restored.ack(a["id"]);self.assertEqual([i for i,_ in restored.batch()],[b["id"]])
            restored.reject(b["id"],"test rejection");self.assertEqual(restored.batch(),[])
            import sqlite3
            with sqlite3.connect(p) as db:self.assertEqual(db.execute("SELECT count(*) FROM rejected").fetchone()[0],1)

if __name__=="__main__":unittest.main()
