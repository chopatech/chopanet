#!/usr/bin/env python3
"""ChopaNet LAN probe: standard Linux iputils ping + Net-SNMP; no external Python packages."""
import concurrent.futures as cf
import ipaddress
import json
import os
import re
import socket
import subprocess
import time
import threading
import urllib.request
import urllib.error
from urllib.parse import urlparse

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, "Redirects refused", headers, fp)

OPENER = urllib.request.build_opener(NoRedirect())
def env_file(path):
    """Read simple KEY=value lines, never execute shell code."""
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line=line.strip()
                if not line or line.startswith("#") or "=" not in line: continue
                key,value=line.split("=",1)
                os.environ.setdefault(key.strip(),value.strip().strip('"').strip("'"))
    except FileNotFoundError:
        pass

def request(base, token, route, body=None, timeout=20):
    data = None if body is None else json.dumps(body, allow_nan=False).encode()
    req=urllib.request.Request(base+route,data=data,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","Accept":"application/json"})
    with OPENER.open(req,timeout=timeout) as response:
        return json.load(response)

def resolve(host, allowed):
    if not isinstance(host,str) or len(host)>253 or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]*",host):
        raise ValueError("Invalid target")
    addresses=socket.getaddrinfo(host,None,socket.AF_INET,socket.SOCK_DGRAM)
    for a in addresses:
        ip=ipaddress.ip_address(a[4][0])
        if ip.is_loopback or ip.is_multicast or ip.is_unspecified or ip.is_link_local: continue
        if any(ip in network for network in allowed):
            return str(ip)
    raise ValueError("Target not in agent allowlist")

def cmd(args, timeout=12):
    return subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE,text=True,encoding="utf-8",errors="replace",timeout=timeout,env={**os.environ,"LC_ALL":"C"},check=False)

def parse_ping(stdout):
    loss=re.search(r"([\d.]+)% packet loss",stdout)
    if not loss: return None,None,None
    rtts=[float(x) for x in re.findall(r"time[=<]([\d.]+)\s*ms",stdout)]
    avg=round(sum(rtts)/len(rtts),3) if rtts else None
    jitter=round(sum(abs(b-a) for a,b in zip(rtts,rtts[1:]))/(len(rtts)-1),3) if len(rtts)>1 else None
    return avg,jitter,float(loss.group(1))

def ping(ip):
    try:
        r=cmd(["ping","-n","-c","5","-i","0.3","-W","1","-w","8",ip],timeout=10)
        avg,jitter,loss=parse_ping(r.stdout)
        if loss is None:return avg,jitter,loss,"ICMP unavailable (check ping permission/tool)"
        return avg,jitter,loss,""
    except (OSError,subprocess.TimeoutExpired):return None,None,None,"ICMP tool unavailable"

def snmp(ip):
    # Configure v3 credentials in the agent user's Net-SNMP config; do not expose the LAN to internet.
    version=os.environ.get("SNMP_VERSION","3")
    if version=="2c":
        community=os.environ.get("SNMP_COMMUNITY","")
        if not community:return "unknown","","","SNMP community not configured"
        auth=["-v","2c","-c",community]
    elif version=="3":
        user=os.environ.get("SNMP_USER","")
        if not user:return "unknown","","","SNMPv3 user not configured"
        auth=["-v","3","-l","authPriv","-u",user]
    else:return "unknown","","","Invalid SNMP_VERSION"
    try:
        r=cmd(["snmpget",*auth,"-t","2","-r","0","-Oqv",ip,".1.3.6.1.2.1.1.5.0",".1.3.6.1.2.1.1.3.0"],timeout=8)
        values=r.stdout.strip().splitlines()
        if r.returncode or len(values)<2 or any("No Such" in x for x in values):return "failed","","","SNMP request failed; verify access and credentials"
        return "ok",values[0][:120],values[1][:120],""
    except (OSError,subprocess.TimeoutExpired):return "unknown","","","SNMP tool unavailable"

def probe(target, allowed):
    row={"id":target["id"],"ping_ms":None,"jitter_ms":None,"loss_pct":None,"snmp_state":"disabled","sysname":"","uptime":"","note":""}
    try: ip=resolve(target["host"],allowed)
    except (ValueError,OSError):row["note"]="Target not resolvable/allowed";row["snmp_state"]="unknown" if target.get("snmp") else "disabled";return row
    row["ping_ms"],row["jitter_ms"],row["loss_pct"],row["note"]=ping(ip)
    if target.get("snmp"):
        row["snmp_state"],row["sysname"],row["uptime"],note=snmp(ip)
        row["note"]="; ".join(filter(None,[row["note"],note]))[:200]
    return row

def office_speed(server_file):
    # This file is maintained by the local administrator, never populated from cloud commands.
    try:
        with open(server_file, encoding="utf-8") as handle:
            servers=json.load(handle)
        if not isinstance(servers,list) or len(servers)!=1 or servers[0].get("id")!=1:
            raise ValueError("One approved server, id 1, required")
        url=urlparse(servers[0]["server"])
        if url.scheme!="https" or not url.hostname or url.username or url.password:
            raise ValueError("HTTPS backend required")
        r=cmd(["librespeed-cli","--local-json",server_file,"--server","1","--simple","--telemetry-level","disabled"],timeout=120)
        if r.returncode:raise ValueError("LibreSpeed CLI failed")
        text=r.stdout+"\n"+r.stderr
        pats={"download_mbps":r"Download rate:\s*([\d.]+)\s*Mbps","upload_mbps":r"Upload rate:\s*([\d.]+)\s*Mbps","ping_ms":r"Ping:\s*([\d.]+)\s*ms","jitter_ms":r"Jitter:\s*([\d.]+)\s*ms"}
        data={k:float(re.search(pattern,text,re.I).group(1)) for k,pattern in pats.items()}
        return {"status":"ok",**data}
    except (OSError,ValueError,KeyError,AttributeError,subprocess.TimeoutExpired):
        return {"status":"failed"}

def native_speed(base, token):
    """Measure office -> same ChopaNet origin. Bounded short samples, no external server."""
    root=base+"/api/ops/browser-speed/"
    try:
        deadline=time.monotonic()+10
        session_start=time.monotonic()
        session=request(base,token,"/api/ops/browser-speed/start?mode=office",{},timeout=4).get("session")
        start_rtt=(time.monotonic()-session_start)*1000
        if not isinstance(session,str) or len(session)>512:raise ValueError("Invalid session")
        def transfer(route,size=0,upload=False):
            remaining=deadline-time.monotonic()
            if remaining<=0:raise TimeoutError("Quick test deadline")
            data=os.urandom(size) if upload else None
            req=urllib.request.Request(root+route,data=data,headers={"X-Chopa-Speed-Session":session,"Cache-Control":"no-store","Content-Type":"application/octet-stream"})
            with OPENER.open(req,timeout=min(4,remaining)) as response:
                if upload or not size:
                    obj=json.loads(response.read(4096))
                    if upload and obj.get("bytes")!=size:raise ValueError("Incomplete upload")
                    if not upload and obj.get("ok") is not True:raise ValueError("Invalid ping")
                    return size
                count=0
                while True:
                    if time.monotonic()>deadline:raise TimeoutError("Quick test deadline")
                    buf=response.read(min(65536,size-count+1))
                    if not buf:break
                    count+=len(buf)
                    if count>size:raise ValueError("Excess download")
                if count!=size:raise ValueError("Incomplete download")
                return count
        pings=[start_rtt]
        rates={"download":[],"upload":[]}
        for i,name in enumerate(("ping","download","ping","upload","ping")*2):
            time.sleep(max(0,session_start+i-time.monotonic()))
            t=time.monotonic()
            if t>=deadline:break
            if name=="ping":
                transfer(f"ping?part={len(pings)-1}")
                pings.append((time.monotonic()-t)*1000)
            else:
                size=131072 if name=="download" else 65536
                transfer(f"{name}?part={len(rates[name])+1}&bytes={size}",size,name=="upload")
                rates[name].append(max(time.monotonic()-t,.001))
        time.sleep(max(0,deadline-time.monotonic()))
        def average(name,size):
            durations=rates[name]
            if not durations:raise ValueError("Incomplete cycle")
            return round(size*8*len(durations)/sum(durations)/1e6,3)
        d,u=average("download",131072),average("upload",65536)
        return {"status":"ok","download_mbps":d,"upload_mbps":u,"ping_ms":round(sum(pings)/len(pings),3),"jitter_ms":round(sum(abs(a-b) for a,b in zip(pings,pings[1:]))/(len(pings)-1),3)}
    except (OSError, ValueError, KeyError, TypeError, urllib.error.URLError) as e:
        print("Native office speed failed:",type(e).__name__,flush=True)
        return {"status":"failed"}

def speed_loop(base,token,interval,mode,server_file):
    def report(result):
        try:
            request(base,token,"/api/ops/agent/speed",result,timeout=4)
            print("Office speed test:",result["status"],flush=True)
        except Exception as e:
            print("Office speed reporting failed:",type(e).__name__,flush=True)
    # Independent background thread: ongoing ICMP/SNMP probes never wait for speed tests.
    while True:
        start=time.monotonic()
        try:
            result=native_speed(base,token) if mode=="chopanet" else office_speed(server_file)
            if mode=="chopanet":
                threading.Thread(target=report,args=(result,),daemon=True).start()
            else:report(result)
        except Exception as e:
            print("Office speed test failed:",type(e).__name__,flush=True)
        remaining=interval-(time.monotonic()-start)
        if remaining>0:time.sleep(remaining)

def main():
    env_file(os.path.join(os.path.dirname(__file__),".env"))
    base=os.environ.get("CHOPANET_URL","").rstrip("/")
    token=os.environ.get("CHOPANET_AGENT_TOKEN","")
    u=urlparse(base)
    if u.scheme!="https" or not u.hostname or u.username or u.password or u.path or u.query or u.fragment or not re.fullmatch(r"[a-f0-9]{64}",token):
        raise SystemExit("Set CHOPANET_URL to the HTTPS origin and CHOPANET_AGENT_TOKEN to your 64-character agent token.")
    try: allowed=[ipaddress.ip_network(v.strip(),strict=False) for v in os.environ.get("ALLOWED_TARGETS","").split(",") if v.strip()]
    except ValueError:raise SystemExit("Invalid ALLOWED_TARGETS; use IPv4 subnets and exact public IPs.")
    if not allowed or any(n.version!=4 or n.prefixlen<16 for n in allowed):
        raise SystemExit("Configure narrow ALLOWED_TARGETS (IPv4, /16 or narrower).")
    interval=max(5,int(os.environ.get("POLL_SECONDS","5")))
    speed_interval=int(os.environ.get("SPEEDTEST_INTERVAL_SECONDS","10"))
    speed_mode=os.environ.get("SPEEDTEST_MODE","chopanet").lower()
    if speed_mode not in ("chopanet","librespeed"):raise SystemExit("Invalid SPEEDTEST_MODE")
    speed_file=os.environ.get("SPEEDTEST_SERVER_FILE",os.path.join(os.path.dirname(__file__),"speedtest-server.json"))
    if speed_mode=="chopanet" and speed_interval>0:speed_interval=10
    minimum=10 if speed_mode=="chopanet" else 3600
    if speed_interval>=minimum:
        threading.Thread(target=speed_loop,args=(base,token,speed_interval,speed_mode,speed_file),daemon=True).start()
    elif speed_interval!=0:print("Speed test off: interval must be >=",minimum,flush=True)
    while True:
        start=time.monotonic()
        try:
            targets=request(base,token,"/api/ops/agent/targets").get("devices",[])[:200]
            sent=0
            with cf.ThreadPoolExecutor(max_workers=12) as pool:
                futures=[pool.submit(probe,t,allowed) for t in targets]
                batch=[]
                for future in cf.as_completed(futures):
                    batch.append(future.result())
                    if len(batch)>=8:
                        sent+=request(base,token,"/api/ops/agent/report",{"samples":batch}).get("accepted",0);batch=[]
                if batch:sent+=request(base,token,"/api/ops/agent/report",{"samples":batch}).get("accepted",0)
            print(time.strftime("%Y-%m-%d %H:%M:%S"),"targets",len(targets),"accepted",sent,flush=True)
        except urllib.error.HTTPError as e:print("API HTTP status",e.code,"; check deployment/token",flush=True)
        except Exception as e:print("Monitoring cycle failed:",type(e).__name__,flush=True)
        time.sleep(max(.25,interval-(time.monotonic()-start)))

if __name__=="__main__":main()
