"""Recreate the local PR #54 host, with no packaged audio and no client entry edits."""
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

REV = '2b91ba37b8a051cda75eb290ba2ada72be59c7c0'
UPSTREAM = Path(r'I:\projects\scau-four-seasons-upstream')
BASE = Path(r'D:\Codex-TestOutputs\wushan-rts\scene-04\marketBase')
OLD = Path(r'D:\Codex-TestOutputs\wushan-rts\scene-03\engine')
REMOTE = 'https://github.com/KevinYoung-Kw/scau-wushan.git'
ROOT = BASE
if len(sys.argv)>1:
    if len(sys.argv)!=2 or not re.fullmatch('rebuild-[A-Za-z0-9_-]{1,40}',sys.argv[1]):
        sys.exit('Use a fresh folder label such as rebuild-01.')
    BASE = ROOT / sys.argv[1]
if BASE.resolve() != BASE or shutil.disk_usage('D:\\').free < 34 * 2**30:
    sys.exit('Staging needs a real D: folder and 34 GiB free.')
BASE.mkdir(exist_ok=True, parents=True)
if any((BASE / p).exists() for p in ('engine', 'game', 'LICENSE', 'LICENSE-MIT')):
    sys.exit('Refusing to overwrite a previous host.')
OBJ = ROOT / 'objects.git'
if OBJ.resolve() != OBJ:
    sys.exit('Refusing an indirect object cache.')
os.chdir(BASE)
os.environ.update(TEMP=str(BASE), TMP=str(BASE), HOME=str(BASE), npm_config_cache=str(BASE/'cache'),
                  NODE_COMPILE_CACHE=str(BASE/'cache/node'), GIT_NO_LAZY_FETCH='1',
                  GIT_TERMINAL_PROMPT='0', GIT_ASKPASS='', GIT_CONFIG_GLOBAL=os.devnull,
                  GIT_CONFIG_NOSYSTEM='1', GIT_OPTIONAL_LOCKS='0')
if not OBJ.exists():
    subprocess.run(['git', 'init', '--bare', str(OBJ)], check=True)
os.environ['GIT_ALTERNATE_OBJECT_DIRECTORIES'] = str(OBJ / 'objects')
git = ['git', '-C', str(UPSTREAM), '-c', 'safe.directory='+UPSTREAM.as_posix(), '-c', 'core.hooksPath=NUL']
def read(*args, data=None):
    return subprocess.check_output(git + list(args), input=data)

entries = []
for row in read('ls-tree','-rz',REV,'--','engine','game/packs','LICENSE','LICENSE-MIT').split(b'\0'):
    if not row: continue
    refs, p = row.decode('utf-8').split('\t', 1)
    kind, typ, oid = refs.split()
    target = BASE / p
    if kind not in ('100644','100755') or typ != 'blob' or not re.fullmatch('[a-f0-9]{40}',oid) or not target.resolve().is_relative_to(BASE):
        sys.exit('Unsupported entry '+p)
    if p.startswith('engine/content/audio/') or re.search(r'\.(wav|mp3|ogg|flac|mid|midi|m4a|aac|opus|webm|oga)(\.gz)?$', p, re.I):
        continue
    entries.append((oid, target))
ids = list(dict.fromkeys(oid for oid,_ in entries))
checks = read('cat-file','--batch-check',data=('\n'.join(ids)+'\n').encode()).decode().splitlines()
missing = [oid for oid,row in zip(ids,checks) if row.endswith(' missing')]
if missing:
    # A bare object cache only. No checkout, credential prompt, hooks or edits to the upstream repo.
    env = os.environ.copy()
    env.pop('GIT_ALTERNATE_OBJECT_DIRECTORIES',None)
    for start in range(0,len(missing),250):
        subprocess.run(['git','-C',str(OBJ),'-c','credential.helper=','-c','core.hooksPath=NUL',
            '-c','protocol.version=2','fetch','--no-tags','--no-write-fetch-head','--no-auto-maintenance',
            '--recurse-submodules=no',REMOTE,*missing[start:start+250]],check=True,env=env)

with subprocess.Popen(git+['cat-file','--batch'],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as stream:
    for oid,target in entries:
        stream.stdin.write((oid+'\n').encode())
        stream.stdin.flush()
        head=stream.stdout.readline().split()
        if len(head)!=3 or head[0].decode()!=oid or head[1]!=b'blob':
            sys.exit('Missing blob '+oid)
        content=stream.stdout.read(int(head[2]))
        if stream.stdout.read(1)!=b'\n' or hashlib.sha1(b'blob '+head[2]+b'\0'+content).hexdigest()!=oid:
            sys.exit('Damaged source '+str(target))
        target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('xb') as out:
            out.write(content)
    stream.stdin.close()
    if stream.wait(): sys.exit('git cat-file failed')
build=BASE/'engine/scripts/build.mjs'
code=build.read_text(encoding='utf-8')
old="const {banks:audioFiles}= (await import('./audio/pack.ts')).gameAudio()"
if code.count(old)!=1 or 'for(const {rhythm} of def.entities)' in code:
    sys.exit('Unexpected PR audio source. Check source version.')
# This revision predates the rhythm compilation loop. No tracks are present.
build.write_text(code.replace(old,'const audioFiles=[]'), encoding='utf-8',newline='\n')
old_modules=OLD/'node_modules'
if (OLD/'package-lock.json').read_bytes().replace(b'\r\n',b'\n')!=(BASE/'engine/package-lock.json').read_bytes():
    sys.exit('Existing dependency lock does not match PR #54.')
if not old_modules.is_dir() or any(x.resolve()!=x for x in [old_modules,*old_modules.rglob('*')]):
    sys.exit('Expected a direct, local dependency tree.')
shutil.copytree(old_modules, BASE/'engine/node_modules')
print('Verified',len(entries),'Git blobs at',REV)
print('Host sources ready at',BASE/'engine')

(BASE/'.wushan-market-stage').touch(exist_ok=False)
