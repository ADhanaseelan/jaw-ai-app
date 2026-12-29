"""Patch a locally modified legacy EC2 user API WITHOUT replacing app.py.

The script checks the known login and WebSocket shape, preserves existing account
authorization, and aborts on an unfamiliar layout. No service restart is done.
Run from the live backend directory after copying session_security.py and login_throttle.py.
"""
import ast
import datetime
import pathlib
import re
import shutil

APP = pathlib.Path("app.py")
MIGRATION_MARK = "# Factory Live 8-hour session migration"


def patch(source):
    if MIGRATION_MARK in source or ("session_authority = SessionAuthority(" in source and "session_router(session_authority, verify)" in source):
        return source
    parsed = ast.parse(source)
    definitions = {node.name: node for node in parsed.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))}
    for name in ("make_token", "verify", "current_user", "login", "ws_app"):
        if name not in definitions:
            raise ValueError("Unexpected auth layout: missing " + name)
    login = definitions["login"]
    if not any(isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "make_token" for n in ast.walk(login)):
        raise ValueError("Login does not call make_token; manual review required")
    if not {"body", "request"} <= {a.arg for a in login.args.args}:
        raise ValueError("Unrecognized login arguments; manual review required")
    if definitions["verify"].end_lineno >= definitions["current_user"].lineno:
        raise ValueError("Unexpected declaration order")
    changes = []
    # For the original legacy WebSocket, capture the token for periodic revocation.
    ws = definitions["ws_app"]
    ws_text = ast.get_source_segment(source, ws)
    count = len(re.findall(r"\bverify\s*\(", ws_text)) + ws_text.count("to_thread(verify, bearer_token)")
    if count == 1:
        match = re.search(r'^([ \t]+)user = verify\((.+)\)\s*$', ws_text, flags=re.M)
        expiry = re.search(r'^([ \t]+)if now >?= ?user\["exp"\]:\s*$', ws_text, flags=re.M)
        if not expiry:
            expiry = re.search(r'^([ \t]+)if now > user\["exp"\]:\s*$', ws_text, flags=re.M)
        if not match or not expiry:
            raise ValueError("Unrecognized WebSocket authentication; manual review required")
        lines = source.splitlines(keepends=True)
        # ast source segment includes the whole function definition, with native indentation.
        for original, replacement in (
            (match, match.group(1) + "bearer_token = " + match.group(2) + "\n" + match.group(1) + "user = await asyncio.to_thread(verify, bearer_token)"),
            (expiry, expiry.group(1) + 'if now >= user["exp"] or not await asyncio.to_thread(verify, bearer_token):'),
        ):
            line = ws.lineno - 1 + ws_text[:original.start()].count("\n")
            changes.append((line, line + 1, replacement + "\n"))
    elif count < 2 and "to_thread(verify" not in ws_text:
        raise ValueError("Could not verify periodic WebSocket authorization")
    # Reserve login attempts before the existing authentication logic.
    insert = login.body[0].lineno - 1
    if isinstance(login.body[0], ast.Expr) and isinstance(login.body[0].value, ast.Constant):
        insert = login.body[0].end_lineno
    changes.append((insert, insert, '    if not _factory_security_throttle.allow(request.client.host if request.client else "?", body.username):\n        raise HTTPException(429, "Too many attempts. Wait one minute.")\n'))
    # This MUST occur before camera_video_router captures verify.
    position = definitions["verify"].end_lineno
    block = '''
# Factory Live 8-hour session migration
from session_security import SessionAuthority, wrap_existing_verifier, session_router, install_security_headers
from login_throttle import LoginThrottle
_factory_session_authority = SessionAuthority(config.SECRET_KEY)
_factory_security_throttle = LoginThrottle()
make_token = _factory_session_authority.issue
verify = wrap_existing_verifier(verify, _factory_session_authority)

'''
    changes.append((position, position, block))
    lines = source.splitlines(keepends=True)
    for start, end, replacement in sorted(changes, reverse=True):
        lines[start:end] = [replacement]
    output = "".join(lines) + "\napp.include_router(session_router(_factory_session_authority, verify))\ninstall_security_headers(app)\n"
    compile(output, str(APP), "exec")
    return output


if __name__ == "__main__":
    try:
        original = APP.read_text(encoding="utf-8")
        # The continuous video viewer must periodically validate the same token.
        if "camera_video_router(" in original:
            camera = pathlib.Path("camera_video.py").read_text(encoding="utf-8")
            if "next_auth" not in camera or camera.count("to_thread(verify, bearer)") < 2:
                raise ValueError("Video viewer revalidation not recognized; manual review required")
        updated = patch(original)
        if updated == original:
            print("Session security already installed.")
        else:
            backup = APP.with_name("app.py.pre-session-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S") + ".bak")
            shutil.copy2(APP, backup)
            temp = APP.with_name("app.py.session-new")
            temp.write_text(updated, encoding="utf-8")
            shutil.copymode(APP, temp)
            temp.replace(APP)
            print("Session security installed. Backup:", backup)
            print("Compile and restart the service only after verifying the change.")
    except (OSError, ValueError, SyntaxError) as exc:
        raise SystemExit("No app.py changes applied: " + str(exc))
