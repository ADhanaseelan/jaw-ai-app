import unittest
from concurrent.futures import ThreadPoolExecutor
from fastapi.testclient import TestClient

from admin_registry_api import create_app
from registry_store import Conflict, MemoryRegistry


class RegistryTests(unittest.TestCase):
    def setUp(self):
        self.store = MemoryRegistry()
        self.client = TestClient(create_app(self.store, "rootadmin", "development-passphrase-44"))
        result = self.login("rootadmin", "development-passphrase-44")
        self.assertEqual(result.status_code, 200)
        self.root = self.auth(result.json())
        self.company = self.post("/api/admin/companies", {"name": "Example Company"})["id"]
        self.plant_a = self.plant("Plant A")
        self.plant_b = self.plant("Plant B")

    def auth(self, login):
        return {"Authorization": "Bearer " + login["token"]}

    def login(self, username, password):
        return self.client.post("/api/auth/login", json={"username": username, "password": password})

    def post(self, path, data, headers=None, expected=201):
        r = self.client.post(path, json=data, headers=headers or self.root)
        self.assertEqual(r.status_code, expected, r.text)
        return r.json()

    def decide(self, item, decision="approved"):
        return self.post("/api/admin/approvals/" + item["approval_id"] + "/decision",
                         {"decision": decision}, expected=200)

    def plant(self, name):
        plant = self.post("/api/admin/plants", {"name": name, "company_id": self.company})
        self.assertEqual(plant["status"], "pending")
        self.decide(plant)
        return plant["id"]

    def staff(self, username, plants, role="operator"):
        return self.post("/api/admin/users", {
            "name": "Example Staff", "username": username, "password": "employee-passphrase-44",
            "company_id": self.company, "plant_ids": plants, "role": role,
        })

    def test_permanent_delete_revokes_access_and_preserves_audit(self):
        item = self.staff("deletable", [self.plant_a])
        self.decide(item)
        old_session = self.auth(self.login("deletable", "employee-passphrase-44").json())
        endpoint = "/api/admin/users/deletable"
        self.assertEqual(self.client.delete(endpoint, headers=old_session).status_code, 403)
        response = self.client.delete(endpoint, headers=self.root)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIsNone(self.store.get("USER", item["id"]))
        self.assertIsNone(self.store.get("USERNAME", "deletable"))
        self.assertEqual(self.client.get("/api/auth/session", headers=old_session).status_code, 401)
        self.assertEqual(self.login("deletable", "employee-passphrase-44").status_code, 401)
        self.assertEqual(self.client.delete(endpoint, headers=self.root).status_code, 404)
        events = self.client.get("/api/admin/audit", headers=self.root).json()["events"]
        found = [event for event in events if event["action"] == "user_permanently_deleted"]
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["actor_id"], self.client.get("/api/me", headers=self.root).json()["id"])
        self.assertEqual(found[0]["target_username"], "deletable")
        self.assertTrue(found[0]["timestamp"])

    def test_permanent_delete_protects_root_and_pending_accounts(self):
        self.assertEqual(self.client.delete("/api/admin/users/rootadmin", headers=self.root).status_code, 403)
        item = self.staff("pendingdelete", [self.plant_a])
        self.assertEqual(self.client.delete("/api/admin/users/pendingdelete", headers=self.root).status_code, 409)
        self.assertIsNotNone(self.store.get("USER", item["id"]))

    def test_approve_login_multiple_plants_and_no_secrets(self):
        item = self.staff("OperatorOne", [self.plant_a, self.plant_b])
        self.assertNotIn("password_hash", item)
        self.assertNotIn("salt", item)
        self.assertEqual(self.login("operatorone", "employee-passphrase-44").status_code, 401)
        self.decide(item)
        r = self.login("OPERATORONE", "employee-passphrase-44")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.json()["plant_ids"]), {self.plant_a, self.plant_b})
        self.assertEqual(len(self.client.get("/api/plants", headers=self.auth(r.json())).json()["plants"]), 2)
        self.assertEqual(self.client.get("/api/admin/users", headers=self.auth(r.json())).status_code, 403)

    def test_denied_request_and_double_decision(self):
        item = self.staff("denieduser", [self.plant_a])
        self.decide(item, "denied")
        self.assertEqual(self.login("denieduser", "employee-passphrase-44").status_code, 401)
        response = self.client.post("/api/admin/approvals/" + item["approval_id"] + "/decision",
                                    headers=self.root, json={"decision": "approved"})
        self.assertEqual(response.status_code, 409)

    def test_unique_username_and_machine_ids(self):
        self.staff("uniqueuser", [self.plant_a])
        response = self.client.post("/api/admin/users", headers=self.root, json={
            "name": "Duplicate", "username": "UNIQUEUSER", "password": "employee-passphrase-44",
            "company_id": self.company, "plant_ids": [self.plant_b],
        })
        self.assertEqual(response.status_code, 409)
        a = self.post("/api/admin/machines", {"name": "Jaw Crusher 01", "type": "Crusher", "plant_id": self.plant_a})
        b = self.post("/api/admin/machines", {"name": "Jaw Crusher 01", "type": "Crusher", "plant_id": self.plant_b})
        self.assertNotEqual(a["id"], b["id"])

    def test_no_cross_plant_or_company_access(self):
        a = self.post("/api/admin/machines", {"name": "Crusher", "type": "Crusher", "plant_id": self.plant_a})
        self.post("/api/admin/machines", {"name": "Crusher", "type": "Crusher", "plant_id": self.plant_b})
        item = self.staff("scopeduser", [self.plant_a])
        self.decide(item)
        h = self.auth(self.login("scopeduser", "employee-passphrase-44").json())
        self.assertEqual([m["id"] for m in self.client.get(f"/api/plants/{self.plant_a}/machines", headers=h).json()["machines"]], [a["id"]])
        self.assertEqual(self.client.get(f"/api/plants/{self.plant_b}/machines", headers=h).status_code, 403)
        self.assertEqual(self.client.get(f"/api/plants/{self.plant_b}", headers=h).status_code, 403)
        other = self.post("/api/admin/companies", {"name": "Other Company"})
        r = self.client.post("/api/admin/users", headers=self.root, json={
            "name": "Bad mapping", "username": "badmapping", "password": "employee-passphrase-44",
            "company_id": other["id"], "plant_ids": [self.plant_a],
        })
        self.assertEqual(r.status_code, 400)

    def test_scoped_admin_cannot_elevate_or_approve(self):
        item = self.staff("limitedadmin", [self.plant_a], "admin")
        self.decide(item)
        h = self.auth(self.login("limitedadmin", "employee-passphrase-44").json())
        self.assertEqual(self.client.get("/api/admin/approvals", headers=h).status_code, 403)
        self.assertEqual(self.client.post("/api/admin/machines", headers=h, json={
            "name": "Other", "type": "Crusher", "plant_id": self.plant_b,
        }).status_code, 403)
        self.assertEqual(self.client.post("/api/admin/users", headers=h, json={
            "name": "Elevated", "username": "elevated", "password": "employee-passphrase-44",
            "company_id": self.company, "plant_ids": [self.plant_a], "role": "admin",
        }).status_code, 403)

    def test_disable_logout_and_reactivation_does_not_revive_session(self):
        item = self.staff("disableduser", [self.plant_a])
        self.decide(item)
        h = self.auth(self.login("disableduser", "employee-passphrase-44").json())
        path = f"/api/admin/users/{item['id']}/status"
        for active in (False, True):
            self.assertEqual(self.client.patch(path, headers=self.root, json={"active": active}).status_code, 200)
            self.assertEqual(self.client.get("/api/auth/session", headers=h).status_code, 401)
        new = self.auth(self.login("disableduser", "employee-passphrase-44").json())
        self.assertEqual(self.client.post("/api/auth/logout", headers=new).status_code, 204)
        self.assertEqual(self.client.get("/api/auth/session", headers=new).status_code, 401)

    def test_inactive_plant_revokes_scope_and_machine_edit_preserves_identity(self):
        m = self.post("/api/admin/machines", {"name": "Crusher", "type": "Crusher", "plant_id": self.plant_a})
        r = self.client.put(f"/api/admin/machines/{m['id']}", headers=self.root,
                            json={"name": "New name", "type": "Crusher", "plant_id": self.plant_b})
        self.assertEqual(r.status_code, 422)
        r = self.client.put(f"/api/admin/machines/{m['id']}", headers=self.root,
                            json={"name": "New name", "type": "Crusher"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["plant_id"], self.plant_a)
        item = self.staff("plantuser", [self.plant_a, self.plant_b])
        self.decide(item)
        h = self.auth(self.login("plantuser", "employee-passphrase-44").json())
        self.assertEqual(self.client.patch(f"/api/admin/plants/{self.plant_a}/status",
                                             headers=self.root, json={"active": False}).status_code, 200)
        self.assertEqual(self.client.get(f"/api/plants/{self.plant_a}", headers=h).status_code, 403)
        self.assertEqual(self.client.get("/api/auth/session", headers=h).json()["plant_ids"], [self.plant_b])

    def test_assignment_change_revokes_existing_session(self):
        item = self.staff("transferuser", [self.plant_a])
        self.decide(item)
        old = self.auth(self.login("transferuser", "employee-passphrase-44").json())
        r = self.client.patch(f"/api/admin/users/{item['id']}/assignments",
                              headers=self.root, json={"plant_ids": [self.plant_b]})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/session", headers=old).status_code, 401)
        h = self.auth(self.login("transferuser", "employee-passphrase-44").json())
        self.assertEqual(self.client.get(f"/api/plants/{self.plant_a}", headers=h).status_code, 403)
        self.assertEqual(self.client.get(f"/api/plants/{self.plant_b}", headers=h).status_code, 200)

    def test_validation_hides_password_and_no_legacy_telemetry(self):
        invalid = self.client.post("/api/auth/login", json={"username": "", "password": "private-test-secret", "unexpected": True})
        self.assertEqual(invalid.status_code, 422)
        self.assertNotIn("private-test-secret", invalid.text)
        self.assertEqual(self.client.get("/api/cloud/latest", headers=self.root).status_code, 404)
        self.assertEqual(self.client.get("/api/live", headers=self.root).status_code, 404)

    def test_registry_atomic_conflict(self):
        def attempt(n):
            try:
                self.store.commit([({"PK":"LOCK","SK":"one","revision":1,"n":n},None),
                                   ({"PK":"SIDE","SK":str(n),"revision":1},None)])
                return True
            except Conflict:
                return False
        with ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(sum(pool.map(attempt, range(8))), 1)
        self.assertEqual(len(self.store.list("SIDE")), 1)


if __name__ == "__main__":
    unittest.main()
