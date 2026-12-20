import importlib.util, pathlib, ipaddress, unittest, io, json
from unittest.mock import patch
from urllib.parse import urlparse, parse_qs
p=pathlib.Path(__file__).resolve().parents[1]/"monitoring-agent"/"agent.py"
spec=importlib.util.spec_from_file_location("agent",p)
agent=importlib.util.module_from_spec(spec);spec.loader.exec_module(agent)
class AgentTest(unittest.TestCase):
    def test_parse_ping(self):
        output="64 bytes from 1.1.1.1: icmp_seq=1 ttl=56 time=10.0 ms\n64 bytes from 1.1.1.1: icmp_seq=2 ttl=56 time=14.0 ms\n5 packets transmitted, 2 received, 60% packet loss"
        self.assertEqual(agent.parse_ping(output),(12.0,4.0,60.0))
        self.assertEqual(agent.parse_ping("5 packets transmitted, 0 received, 100% packet loss"),(None,None,100.0))
        self.assertEqual(agent.parse_ping("operation not permitted"),(None,None,None))
    def test_allowlist(self):
        self.assertEqual(agent.resolve("192.168.88.1",[ipaddress.ip_network("192.168.88.0/24")]),"192.168.88.1")
        with self.assertRaises(ValueError):agent.resolve("127.0.0.1",[ipaddress.ip_network("127.0.0.0/24")])
        with self.assertRaises(ValueError):agent.resolve("192.168.99.1",[ipaddress.ip_network("192.168.88.0/24")])
    def test_native_office_speed(self):
        calls=[]
        class FakeOpener:
            def open(self,req,timeout):
                assert req.full_url.startswith("https://chopanet.test/api/ops/browser-speed/")
                url=urlparse(req.full_url);q=parse_qs(url.query);name=url.path.rsplit("/",1)[-1];calls.append(name)
                if name=="start":
                    assert q["mode"]==["office"]
                    assert req.get_header("Authorization")=="Bearer "+("a"*64)
                    return io.BytesIO(b'{"session":"test-session"}')
                assert req.get_header("X-chopa-speed-session")=="test-session"
                if name=="ping":return io.BytesIO(b'{"ok":true}')
                n=int(q["bytes"][0])
                if name=="download":
                    assert n==131072
                    return io.BytesIO(b"x"*n)
                assert name=="upload" and n==65536 and len(req.data)==n
                return io.BytesIO(json.dumps({"bytes":n}).encode())
        with patch.object(agent,"OPENER",FakeOpener()):
            result=agent.native_speed("https://chopanet.test","a"*64)
        self.assertEqual(result["status"],"ok")
        self.assertGreater(result["download_mbps"],0)
        self.assertGreater(result["upload_mbps"],0)
        self.assertEqual(calls.count("ping"),1)
        self.assertEqual(calls.count("download"),1)
        self.assertEqual(calls.count("upload"),1)
        with patch.object(agent,"request",side_effect=ValueError("unavailable")):
            self.assertEqual(agent.native_speed("https://chopanet.test","a"*64)["status"],"failed")
if __name__=="__main__":unittest.main()
