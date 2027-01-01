"""Ein Handy verbinden: Adresse über Tailscale, Zugangscode und wer damit hereinkommt.

Nachgestellt ist nur das Programm „tailscale“. Es merkt sich, was bereitgestellt wurde.
"""

import json
import os
import stat
import sys
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness_api.main import create_app
from harness_api.phone import phone_command
from tests.conftest import PausingEngine, make_settings

NAME = "buero.beispiel.ts.net"
URL = f"https://{NAME}:8443"
# So kommt eine Anfrage an, die Tailscale vom Handy weiterreicht.
FROM_PHONE = {"X-Forwarded-For": "100.64.0.2", "X-Forwarded-Host": f"{NAME}:8443"}

PROGRAM = f"""#!{sys.executable}
import json, pathlib, sys, time
here = pathlib.Path(__file__).parent
args = sys.argv[1:]
served = here / "served.json"
mounts = json.loads(served.read_text()) if served.exists() else {{}}
mode = (here / "mode").read_text() if (here / "mode").exists() else ""
if args[0] == "status":
    state = "NeedsLogin" if mode == "signed-out" else "Running"
    print(json.dumps({{"BackendState": state, "Self": {{"DNSName": "{NAME}."}}}}))
elif args[:2] == ["serve", "status"]:
    print(json.dumps({{"Web": {{"{NAME}:8443": {{"Handlers": mounts}}}}}} if mounts else {{}}))
elif mode == "denied":
    sys.exit("Access denied: serve config denied")
elif mode == "no-https":
    print("To enable, visit:\\n\\n  https://login.tailscale.com/f/serve?node=abc", flush=True)
    time.sleep(60)
else:
    path = next(arg for arg in args if arg.startswith("--set-path=")).partition("=")[2]
    assert "--bg" in args and "--https=8443" in args
    served.write_text(json.dumps({{**mounts, path: args[-1]}}))
"""


@pytest.fixture
def tailscale(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "tailscale"
    folder.mkdir()
    program = folder / "tailscale"
    program.write_text(PROGRAM, encoding="utf-8")
    program.chmod(program.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setenv("PATH", f"{folder}{os.pathsep}{os.environ['PATH']}")
    return folder


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    with TestClient(create_app(make_settings(tmp_path), engine=PausingEngine())) as test_client:
        yield test_client


def phone(code: str) -> dict[str, str]:
    return {**FROM_PHONE, "Authorization": f"Bearer {code}"}


@pytest.mark.skipif(sys.platform == "win32", reason="das nachgestellte Programm braucht „#!“")
class TestOnTheOwnDevice:
    def test_connecting_opens_one_address_for_interface_and_agent(
        self, client: TestClient, tailscale: Path
    ) -> None:
        assert client.get("/api/phone").json() == {"url": None, "code": None}
        connected = client.post("/api/phone").json()
        assert connected["url"] == URL and connected["code"]
        assert json.loads((tailscale / "served.json").read_text()) == {
            "/": "http://127.0.0.1:3000",
            "/api": "http://127.0.0.1:8000/api",
            "/api/oauth": "http://127.0.0.1:3000/api/oauth",
        }
        # Ein zweites Handy bekommt denselben Code, sonst wäre das erste draußen.
        assert client.get("/api/phone").json() == connected
        assert client.post("/api/phone").json() == connected

    def test_phone_needs_the_code_and_this_device_does_not(
        self, client: TestClient, tailscale: Path
    ) -> None:
        assert client.get("/api/agents", headers=FROM_PHONE).status_code == 401
        code = client.post("/api/phone").json()["code"]
        assert client.get("/api/agents", headers=FROM_PHONE).status_code == 401
        assert client.get("/api/agents", headers=phone("falsch")).status_code == 401
        assert client.get("/api/agents", headers=phone(code)).status_code == 200
        assert client.get("/api/agents").status_code == 200

    def test_phone_opens_files_with_its_token(self, client: TestClient, tailscale: Path) -> None:
        code = client.post("/api/phone").json()["code"]
        token = client.get("/api/setup", headers=phone(code)).json()["file_token"]
        (bot, *_) = client.get("/api/agents").json()
        path = f"/api/agents/{bot['id']}/library/file?path=fehlt.txt"
        assert client.get(path, headers=FROM_PHONE).status_code == 401
        assert client.get(f"{path}&file_token={token}", headers=FROM_PHONE).status_code == 404

    def test_new_code_locks_lost_phones_out(self, client: TestClient, tailscale: Path) -> None:
        old = client.post("/api/phone").json()["code"]
        new = client.post("/api/phone/code").json()["code"]
        assert client.get("/api/agents", headers=phone(old)).status_code == 401
        assert client.get("/api/agents", headers=phone(new)).status_code == 200

    def test_code_survives_a_restart(self, tmp_path: Path, tailscale: Path) -> None:
        codes = []
        for _ in range(2):
            app = create_app(make_settings(tmp_path), engine=PausingEngine())
            with TestClient(app) as client:
                codes.append(client.post("/api/phone").json()["code"])
        assert codes[0] == codes[1]

    @pytest.mark.parametrize(
        ("mode", "text", "link"),
        [
            ("signed-out", "melde dich an", None),
            ("denied", "sudo tailscale set --operator", None),
            ("no-https", "https", "https://login.tailscale.com/f/serve?node=abc"),
        ],
    )
    def test_says_what_is_missing(
        self,
        client: TestClient,
        tailscale: Path,
        monkeypatch: pytest.MonkeyPatch,
        mode: str,
        text: str,
        link: str | None,
    ) -> None:
        monkeypatch.setattr("harness_api.phone._WAIT_SECONDS", 1)
        (tailscale / "mode").write_text(mode)
        answer = client.post("/api/phone")
        assert answer.status_code == 409
        assert text in answer.json()["detail"] and answer.json()["link"] == link


def test_without_tailscale_it_says_so(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("harness_api.phone.shutil.which", lambda _: None)
    answer = client.post("/api/phone", headers={"X-UI-Language": "en"})
    assert answer.status_code == 409
    assert answer.json()["detail"] == "Tailscale is not installed on this device."
    assert client.get("/api/phone").json() == {"url": None, "code": None}


# Auf einem Server steht die Adresse fest, und jede Person nimmt ihren eigenen Code.
def test_server_knows_its_address(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, access_code="admin-code", phone_url=URL)
    headers = {"Authorization": "Bearer admin-code"}
    with TestClient(create_app(settings, engine=PausingEngine()), headers=headers) as client:
        assert client.get("/api/phone").json() == {"url": URL, "code": None}
        assert client.post("/api/phone").json() == {"url": URL, "code": None}


@pytest.mark.skipif(sys.platform == "win32", reason="das nachgestellte Programm braucht „#!“")
def test_server_command_opens_the_address_and_prints_it(
    tailscale: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    for key, value in {"HOST": "100.64.0.1", "PORT": "8000", "WEB_PORT": "3000"}.items():
        monkeypatch.setenv(f"HARNESS_{key}", value)
    phone_command()
    assert capsys.readouterr().out.strip() == URL
    served = json.loads((tailscale / "served.json").read_text())
    assert served["/api"] == "http://100.64.0.1:8000/api"

    (tailscale / "mode").write_text("denied")
    with pytest.raises(SystemExit, match="Tailscale erlaubt das noch nicht"):
        phone_command()


def test_renewed_code_locks_out_every_other_device_on_a_server(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, access_code="admin-code")

    def status(code: str) -> int:
        return client.get("/api/agents", headers={"Authorization": f"Bearer {code}"}).status_code

    with TestClient(create_app(settings, engine=PausingEngine())) as client:
        admin = {"Authorization": "Bearer admin-code"}
        mia = client.post("/api/people", json={"name": "Mia"}, headers=admin).json()["code"]
        renewed = client.post("/api/phone/code", headers=admin).json()["code"]
        own = {"Authorization": f"Bearer {mia}"}
        renewed_mia = client.post("/api/phone/code", headers=own).json()["code"]
        assert [status(code) for code in ("admin-code", mia)] == [401, 401]
        assert [status(code) for code in (renewed, renewed_mia)] == [200, 200]

    with TestClient(create_app(settings, engine=PausingEngine())) as client:
        assert status("admin-code") == 401 and status(renewed) == 200

    # Wer sich aussperrt, trägt auf dem Server selbst einen neuen Code ein.
    reset = make_settings(tmp_path, access_code="neuer-code")
    with TestClient(create_app(reset, engine=PausingEngine())) as client:
        assert status("neuer-code") == 200 and status(renewed) == 401


def test_appointed_admin_renews_their_own_code_and_not_the_hosts(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, access_code="admin-code")
    with TestClient(create_app(settings, engine=PausingEngine())) as client:

        def setup(code: str) -> dict:
            return client.get("/api/setup", headers={"Authorization": f"Bearer {code}"}).json()

        host = {"Authorization": "Bearer admin-code"}
        mia = client.post("/api/people", json={"name": "Mia"}, headers=host).json()
        client.put(f"/api/people/{mia['id']}/admin", json={"admin": True}, headers=host)
        assert setup(mia["code"])["file_token"] != setup("admin-code")["file_token"]

        own = {"Authorization": f"Bearer {mia['code']}"}
        renewed = client.post("/api/phone/code", headers=own).json()["code"]
        assert setup(renewed)["person"]["name"] == "Mia"
        assert client.get("/api/agents", headers=host).status_code == 200
        assert client.get("/api/agents", headers=own).status_code == 401


def test_server_without_address_says_what_to_do(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, access_code="admin-code")
    with TestClient(create_app(settings, engine=PausingEngine())) as client:
        answer = client.post("/api/phone", headers={"Authorization": "Bearer admin-code"})
    assert answer.status_code == 409
    assert "Installationsbefehl" in answer.json()["detail"]
