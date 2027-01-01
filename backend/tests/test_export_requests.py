"""Isolated integration tests for consent-based local report export endpoints."""
import base64
import tempfile
import unittest
from pathlib import Path
from fastapi.testclient import TestClient
from live_app import create_app

class ExportRequestTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.app=create_app(Path(self.tmp.name)/"export.sqlite","rootadmin","testpassword123")
        self.context=TestClient(self.app)
        self.client=self.context.__enter__()
        self.admin=self._login("rootadmin","testpassword123")
        self._register("plant",{"id":"plant1","name":"Plant One","client":"Test Company"})
        self._register("user",{"username":"operator1","password":"eightpass",
                               "role":"operator","plant_id":"plant1"})
        self.operator=self._login("operator1","eightpass")

    def tearDown(self):
        self.context.__exit__(None,None,None)
        self.tmp.cleanup()

    def _login(self,user,password):
        result=self.client.post("/api/auth/login",json={"username":user,"password":password})
        self.assertEqual(result.status_code,200,result.text)
        return {"Authorization":"Bearer "+result.json()["token"]}

    def _register(self,kind,payload):
        response=self.client.post("/api/admin/approvals",headers=self.admin,
            json={"kind":kind,"payload":payload})
        self.assertEqual(response.status_code,201,response.text)
        item=response.json()["request"]["id"]
        result=self.client.post("/api/admin/approvals/"+item+"/review",headers=self.admin,
            json={"decision":"approve","note":"Verified test fixture"})
        self.assertEqual(result.status_code,200,result.text)
        return result.json()

    def _new(self):
        r=self.client.post("/api/export-requests",headers=self.admin,json={"username":"operator1"})
        self.assertEqual(r.status_code,201,r.text)
        return r.json()["request"]["id"]

    def test_consent_required_and_access_control(self):
        request_id=self._new()
        download="/api/export-requests/"+request_id+"/pdf"
        self.assertEqual(self.client.get(download,headers=self.admin).status_code,404)
        self.assertEqual(self.client.get(download).status_code,401)
        self.assertEqual(self.client.post("/api/export-requests",headers=self.operator,
            json={"username":"operator1"}).status_code,403)
        # The submitted PDF is explicitly selected and approved by the operator.
        pdf=b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"
        response=self.client.post("/api/export-requests/"+request_id+"/approve",
            headers=self.operator,json={"pdf_base64":base64.b64encode(pdf).decode()})
        self.assertEqual(response.status_code,200,response.text)
        fetched=self.client.get(download,headers=self.admin)
        self.assertEqual(fetched.status_code,200,fetched.text)
        self.assertEqual(fetched.content,pdf)
        self.assertEqual(self.client.get(download,headers=self.operator).status_code,403)
        self.assertEqual(self.client.post("/api/export-requests/"+request_id+"/approve",
            headers=self.operator,json={"pdf_base64":base64.b64encode(pdf).decode()}).status_code,409)

    def test_reject_does_not_upload(self):
        request_id=self._new()
        path="/api/export-requests/"+request_id
        self.assertEqual(self.client.post(path+"/reject",headers=self.operator).status_code,200)
        self.assertEqual(self.client.get(path+"/pdf",headers=self.admin).status_code,404)
        pdf=base64.b64encode(b"%PDF-1.4\n%%EOF").decode()
        self.assertEqual(self.client.post(path+"/approve",headers=self.operator,
            json={"pdf_base64":pdf}).status_code,409)

    def test_only_registered_active_operator_can_receive_request(self):
        self.assertEqual(self.client.post("/api/export-requests",headers=self.admin,
            json={"username":"unknown"}).status_code,404)
        self.assertEqual(self.client.post("/api/export-requests",headers=self.admin,
            json={"username":"rootadmin"}).status_code,404)

if __name__=="__main__":
    unittest.main()
