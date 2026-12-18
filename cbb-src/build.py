import re
import os
MODS=[n for n in range(19,70) if os.path.exists(f'f{n}.js')]
g=open('game.js').read();f='\n'.join(open(f'f{n}.js').read() for n in MODS)
f=f.replace('/*D64*/null',open('d64.json').read())
f=f.replace('/*PH64*/null',open('ph64.json').read())
f=f.replace('/*H66*/null',open('h66.json').read())
import shutil;shutil.copytree('../ph','../ghp2/cbb/ph',dirs_exist_ok=True)
k="Object.assign(ACT,ACT17);patchACT18();"
assert g.count(k)==1
js=g.replace(k,f+"\n"+k+"".join(f"patch{n}();" for n in MODS))
pre=open('pre.html').read();post=open('post.html').read();css=open('css19.css').read()+''.join(open(f).read() for f in sorted(os.listdir('.')) if re.match(r'css[34]\d\.css$',f))
i=pre.rindex("</style>");pre2=pre[:i]+css+pre[i:]
import subprocess
open('_tmp_page.html','w').write(pre2)
subprocess.run(['python3','ice.py','_tmp_page.html','_ice.css'],check=True)
ice=open('icebase.css').read()+open('_ice.css').read()+open('icebase.css').read()
i=pre2.rindex("</style>");pre2=pre2[:i]+ice+pre2[i:]
open('../ghp2/cbb/index.html','w').write(pre2+js+post)
import base64,json as _j
LD={f[:-5]:"data:image/webp;base64,"+base64.b64encode(open('../logos/emb/'+f,'rb').read()).decode() for f in os.listdir('../logos/emb') if f.endswith('.webp')}
lines=pre2.split("\n");art="\n".join(lines[14:])+"const LOGO_DATA="+_j.dumps(LD,separators=(",",":"))+";\n"+js+"</script>\n"
open('../cbb-dynasty.html','w').write(art)
open('test.js.txt','w').write(js)
print("ok",len(pre2+js+post))
