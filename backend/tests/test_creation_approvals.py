"""Security and persistence checks for audited registration approvals."""
import tempfile
import unittest
from pathlib import Path
from fastapi.testclient import TestClient
from live_app import create_app

class ApprovalTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.context=TestClient(create_app(Path(self.tmp.name)/"live.sqlite","rootadmin","secure-testing-password"))
        self.client=self.context.__enter__()
        auth=self.client.post("/api/auth/login",json={"username":"rootadmin","password":"secure-testing-password"})
        self.assertEqual(auth.status_code,200,auth.text)
        self.admin={"Authorization":"Bearer "+auth.json()["token"]}
    def tearDown(self):
        self.context.__exit__(None,None,None)
        self.tmp.cleanup()

    def submit(self,kind,payload):
        r=self.client.post("/api/admin/approvals",headers=self.admin,json={"kind":kind,"payload":payload})
        self.assertEqual(r.status_code,201,r.text)
        return r.json()["request"]

    def review(self,item,decision="approve",note="Verified request details"):
        return self.client.post("/api/admin/approvals/"+item["id"]+"/review",headers=self.admin,
            json={"decision":decision,"note":note})

    def test_pending_is_not_created_and_cannot_bypass_review(self):
        self.assertEqual(self.client.get("/api/admin/approvals").status_code,401)
        # Legacy create API must enqueue rather than bypass review.
        legacy=self.client.post("/api/admin/plants",headers=self.admin,
            json={"id":"plant1","name":"Plant","client":"Company"})
        self.assertEqual(legacy.status_code,201,legacy.text)
        item=legacy.json()["request"]
        self.assertEqual(item["status"],"pending")
        self.assertEqual(self.client.get("/api/live",headers=self.admin).json()["plants"],[])
        self.assertEqual(self.client.post("/api/admin/approvals",headers=self.admin,
            json={"kind":"plant","payload":{"id":"plant1","name":"Plant","client":"Company"}}).status_code,409)
        self.assertEqual(self.review(item,note="").status_code,422)
        result=self.review(item)
        self.assertEqual(result.status_code,200,result.text)
        self.assertEqual(result.json()["request"]["status"],"approved")
        self.assertEqual(self.client.get("/api/live",headers=self.admin).json()["plants"][0]["id"],"plant1")
        self.assertEqual(self.review(item).status_code,409)
        events=self.client.get("/api/admin/activity",headers=self.admin).json()["events"]
        self.assertTrue(any(e["action"]=="approval.approve.plant" for e in events))

    def test_reject_preserves_audit_without_creating(self):
        item=self.submit("plant",{"id":"denied","name":"Denied plant","client":"Company"})
        result=self.review(item,"reject","Invalid ownership documents")
        self.assertEqual(result.status_code,200,result.text)
        self.assertEqual(result.json()["request"]["review_note"],"Invalid ownership documents")
        self.assertEqual(self.client.get("/api/live",headers=self.admin).json()["plants"],[])
        self.assertEqual(self.review(item).status_code,409)

    def test_password_never_disclosed_and_only_approved_user_can_login(self):
        plant=self.submit("plant",{"id":"plant1","name":"Plant","client":"Company"})
        self.assertEqual(self.review(plant).status_code,200)
        user=self.submit("user",{"username":"operator1","password":"super-secret-password!",
                                 "role":"operator","plant_id":"plant1"})
        queue=self.client.get("/api/admin/approvals",headers=self.admin)
        self.assertEqual(queue.status_code,200)
        self.assertNotIn("super-secret-password!",queue.text)
        self.assertNotIn("password_hash",queue.text)
        self.assertNotIn("password_salt",queue.text)
        self.assertEqual(self.client.post("/api/auth/login",
            json={"username":"operator1","password":"super-secret-password!"}).status_code,401)
        result=self.review(user)
        self.assertEqual(result.status_code,200,result.text)
        self.assertEqual(self.client.post("/api/auth/login",
            json={"username":"operator1","password":"super-secret-password!"}).status_code,200)
        self.assertNotIn("password",result.text)

    def test_machine_one_time_key_and_scope(self):
        plant=self.submit("plant",{"id":"plant1","name":"Plant","client":"Company"})
        self.assertEqual(self.review(plant).status_code,200)
        m=self.submit("machine",{"plant_id":"plant1","id":"A1","name":"Crusher","type":"Jaw Crusher",
                                  "source":"api","camera_id":None})
        self.assertEqual(self.client.get("/api/live",headers=self.admin).json()["plants"][0]["machines"],[])
        approved=self.review(m)
        self.assertEqual(approved.status_code,200,approved.text)
        key=approved.json()["ingest_key"]
        self.assertGreater(len(key),20)
        self.assertNotIn(key,self.client.get("/api/admin/approvals",headers=self.admin).text)
        self.assertEqual(self.client.get("/api/live",headers=self.admin).json()["plants"][0]["machines"][0]["id"],"A1")

    def test_operator_cannot_approve_or_view_queue(self):
        plant=self.submit("plant",{"id":"plant1","name":"Plant","client":"Company"})
        self.assertEqual(self.review(plant).status_code,200)
        user=self.submit("user",{"username":"operator1","password":"secure-op-password",
                                 "role":"operator","plant_id":"plant1"})
        self.assertEqual(self.review(user).status_code,200)
        token=self.client.post("/api/auth/login",
          json={"username":"operator1","password":"secure-op-password"}).json()["token"]
        operator={"Authorization":"Bearer "+token}
        pending=self.submit("plant",{"id":"plant2","name":"Plant Two","client":"Company"})
        self.assertEqual(self.client.get("/api/admin/approvals",headers=operator).status_code,403)
        self.assertEqual(self.client.post("/api/admin/approvals",headers=operator,
            json={"kind":"plant","payload":{"id":"bad","name":"Bad","client":"Bad"}}).status_code,403)
        self.assertEqual(self.client.post("/api/admin/approvals/"+pending["id"]+"/review",
            headers=operator,json={"decision":"approve","note":"not authorized"}).status_code,403)

if __name__=="__main__":
    unittest.main()
