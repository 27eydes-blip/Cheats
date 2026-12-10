import re
g=open('game.js').read();f=open('f19.js').read()+'\n'+open('f20.js').read()+'\n'+open('f21.js').read()+'\n'+open('f22.js').read()+'\n'+open('f23.js').read()+'\n'+open('f24.js').read()+'\n'+open('f25.js').read()+'\n'+open('f26.js').read()+'\n'+open('f27.js').read()+'\n'+open('f28.js').read()+'\n'+open('f29.js').read()+'\n'+open('f30.js').read()
k="Object.assign(ACT,ACT17);patchACT18();"
assert g.count(k)==1
js=g.replace(k,f+"\n"+k+"patch19();patch20();patch21();patch22();patch23();patch24();patch25();patch26();patch27();patch28();patch29();patch30();")
pre=open('pre.html').read();post=open('post.html').read();css=open('css19.css').read()
i=pre.rindex("</style>");pre2=pre[:i]+css+pre[i:]
import subprocess
open('_tmp_page.html','w').write(pre2)
subprocess.run(['python3','ice.py','_tmp_page.html','_ice.css'],check=True)
ice=open('icebase.css').read()+open('_ice.css').read()+open('icebase.css').read()
i=pre2.rindex("</style>");pre2=pre2[:i]+ice+pre2[i:]
open('../ghp2/cbb/index.html','w').write(pre2+js+post)
lines=pre2.split("\n");art="\n".join(lines[14:])+js+"</script>\n"
open('../cbb-dynasty.html','w').write(art)
open('test.js.txt','w').write(js)
print("ok",len(pre2+js+post))
