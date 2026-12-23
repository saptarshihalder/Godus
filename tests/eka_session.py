"""Run with Wrangler on 8792. Only the model response is simulated."""
import hashlib
import json
from pathlib import Path
import secrets
import sys
import threading
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from websockets.sync.client import connect

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eka

origin = eka.GODUS if "--live" in sys.argv else "http://127.0.0.1:8792"
host = secrets.token_hex(32)
client = hashlib.sha256(host.encode()).hexdigest()
design = dict(name="River Gates", biome="rift", light="day", weather="clear", landmark="gate",
              foliage=0.46, relief=0.52, accent="#af6344", motifs=["gate"], cues=["tunnel","river town"])


def call(action, data=None, key=client, source=origin):
    req = Request(origin+"/api/eka/"+action, data=json.dumps(data or {}).encode(),
                  headers={"User-Agent":"Godus-EKA-Check/1.0","Content-Type":"application/json", "Origin":source, "Authorization":"Bearer "+key})
    try:
        with urlopen(req, timeout=20) as res:
            return res.status, json.load(res)
    except HTTPError as exc:
        return exc.code, None


def check():
    assert call("ready")[0] == 503
    with connect(origin.replace("http","ws",1)+"/api/eka/host",
                 additional_headers={"Authorization":"Bearer "+host}) as ws:
        assert call("ready")[0] == 200
        assert call("ready", key=host)[0] == 503
        assert call("ready", source="https://unrelated.example")[0] == 403
        assert call("world", {"prompt":"x", "url":"internal"})[0] == 422
        for kind, output, status in [("world",design,200), ("event",{"weather":"rain"},200),
                                     ("event",{"script":"no"},422)]:
            result = []
            t = threading.Thread(target=lambda:result.append(call(kind,{"prompt":"a tunnel in Chinsurah"})))
            t.start()
            payload = json.loads(ws.recv(timeout=10))
            assert payload["payload"]["model"] == "eka"
            assert payload["payload"]["response_format"]["json_schema"]["name"] == kind
            assert call(kind,{"prompt":"competing request"})[0] == 429
            ws.send(json.dumps(dict(id="stale",content="{}")))
            ws.send(json.dumps(dict(id=payload["id"], content=json.dumps(output))))
            t.join(timeout=10)
            assert result and result[0][0]==status, result
            if status==200:
                assert result[0][1]==output
        t = threading.Thread(target=lambda:result.append(call("world",{"prompt":"unplug"})))
        t.start()
        ws.recv(timeout=10)
    t.join(timeout=10)
    assert result[-1][0]==503
    assert call("ready")[0]==503
    print("Session routing, isolation, contention, schema, disconnect passed", origin)


if __name__ == "__main__":
    check()
