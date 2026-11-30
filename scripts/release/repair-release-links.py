import json,os,glob
import sys
REL=sys.argv[1]
ROOT=REL+'/node_modules'; PROF=REL+'/profiles/plus/node_modules'
def resolve(name):
    for base in (ROOT,PROF):
        p=os.path.join(base,name)
        if os.path.exists(p): return p
    hits=glob.glob(os.path.join(ROOT,'.pnpm',name.replace('/','+')+'@*','node_modules',name))
    return hits[0] if hits else None
pkgs=[]
for r in (REL+'/packages',REL+'/vendor',REL+'/apps'):
    for dp,ds,fs in os.walk(r):
        if 'node_modules' in dp.split(os.sep): continue
        if 'package.json' in fs: pkgs.append(dp)
links=0; unres=set()
for d in pkgs:
    try: pkg=json.load(open(os.path.join(d,'package.json')))
    except: continue
    deps=set()
    for k in ('dependencies','peerDependencies','optionalDependencies'):
        deps |= set((pkg.get(k) or {}).keys())
    nm=os.path.join(d,'node_modules')
    for name in deps:
        link=os.path.join(nm,name)
        if os.path.exists(link): continue
        src=resolve(name)
        if not src: unres.add(name); continue
        os.makedirs(os.path.dirname(link),exist_ok=True)
        try: os.symlink(os.path.relpath(src,os.path.dirname(link)),link); links+=1
        except FileExistsError: pass
print('  packages:',len(pkgs),'links added:',links,'unresolved:',len(unres))
for u in list(unres)[:5]: print('   MISS',u)