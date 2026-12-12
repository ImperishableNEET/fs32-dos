from pathlib import Path
import base64,io,zipfile,tarfile,struct,zlib,re,html,hashlib
P=Path(__file__).resolve().parent
ROOT=P.parent
def archive(files):
    stream=io.BytesIO()
    with zipfile.ZipFile(stream,'w',compression=zipfile.ZIP_DEFLATED) as out:
        for name,body in sorted(files.items()):
            info=zipfile.ZipInfo(name,(2025,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED
            out.writestr(info,body)
    return stream.getvalue()
with tarfile.open(P/'xterm-xterm-5.5.0.tgz') as tar:
    xt={k:tar.extractfile('package/'+name).read() for k,name in [('xterm.js','lib/xterm.js'),('xterm.css','css/xterm.css'),('xterm-LICENSE','LICENSE')]}
assets={name:(P/name).read_bytes() for name in ['index.html','terminal.html','devices.js','console.js','prompt.json','field.img','map.json']}
src={f'dos/{name}':(P/name).read_bytes() for name in ['README.md','compile.py','translate.py','fast.c','layout.ld','disk.py','build.py','test.cjs','test_a64.cjs','test_browser.py','kernel.zip','freecom.zip','xterm-xterm-5.5.0.tgz','EVERYBIT.COM','A64.BAT','everybit.asm','FSFETCH.COM','fsfetch.asm','index.html','console.js','terminal.html','devices.js','measurements.json']}
src['LICENSE']=(ROOT/'LICENSE').read_bytes()
for name in ['8086tiny.c','bios_source/bios.asm','license.txt']:
    src['guest/'+name]=(ROOT/'guest'/name).read_bytes()
page=(ROOT/'emulator.html').read_text(encoding='utf-8-sig')
src['emulator.html']=(ROOT/'emulator.html').read_bytes()
for f in re.findall(r'<script src="([^"]+)"></script>',page):
    src[f]=(ROOT/f).read_bytes()
    js=src[f].decode('utf-8-sig').replace('</script','<\\/script')
    page=page.replace('<script src="'+f+'"></script>','<script>'+js+'</script>')
for f in ['machine/monitor.rom','machine/geometry-unit.wasm','machine/vendor/sval-0.6.12.js',
          'machine/vendor/Sval-LICENSE.txt','machine/vendor/Acorn-LICENSE.txt','machine/vendor/three-LICENSE.txt','machine/geometry-unit.c']:
    src[f]=(ROOT/f).read_bytes()
src['dos/xterm-LICENSE']=xt['xterm-LICENSE']
with zipfile.ZipFile(P/'kernel.zip') as kernel, zipfile.ZipFile(P/'freecom.zip') as shell:
    src['dos/FreeCOM-LICENSE.txt']=shell.read('BIN/FREECOM/LICENSE.TXT')
    with zipfile.ZipFile(io.BytesIO(kernel.read('SOURCE/KERNEL/SOURCES.ZIP'))) as sources:
        name=next(n for n in sources.namelist() if n.lower().endswith('copying') or n.lower().endswith('copying.txt'))
        src['dos/FreeDOS-kernel-LICENSE.txt']=sources.read(name)
assets.update(xt)
assets['source.zip']=archive(src)
assets['indexed.sdk']=b'1'
rom=(P/'dos.rom').read_bytes();ram=(P/'boot.ram').read_bytes()
cart=bytearray(struct.pack('<4s5I',b'FC32',1,len(rom),0,len(ram),len(assets))+rom+ram)
for name,body in assets.items():
    key=name.encode();cart.extend(struct.pack('<HI',len(key),len(body))+key+body)
cart.extend(struct.pack('<I',zlib.crc32(cart)))
def blob(name,body):
    return '<script type="application/octet-stream" id="'+name+'">'+base64.b64encode(body).decode()+'</script>'
embedded=blob('station-monitor',src['machine/monitor.rom'])+blob('bundled-cartridge',cart)+blob('geometry-unit',src['machine/geometry-unit.wasm'])
legal='\n\n'.join(src[name].decode('utf-8',errors='replace') for name in ['dos/README.md','LICENSE','guest/license.txt','dos/xterm-LICENSE','dos/FreeDOS-kernel-LICENSE.txt','dos/FreeCOM-LICENSE.txt']+[n for n in src if n.startswith('machine/vendor/') and n.endswith('LICENSE.txt')])
page=page.replace('<script>',embedded+'<template id="portable-notices"><pre>'+html.escape(legal)+'</pre></template><script>',1)
(ROOT/'FS32-FreeDOS.fc32').write_bytes(cart)
(ROOT/'FS32-FreeDOS.html').write_text(page,encoding='utf8')
(ROOT/'FS32-FreeDOS-source.zip').write_bytes(assets['source.zip'])
print('Cartridge:',len(cart),'bytes; SHA-256',hashlib.sha256(cart).hexdigest())
