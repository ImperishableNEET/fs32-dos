from pathlib import Path
import io, zipfile, struct, subprocess
P=Path(__file__).resolve().parent
def media():
    with zipfile.ZipFile(P/'kernel.zip') as kernel, zipfile.ZipFile(P/'freecom.zip') as shell:
        with zipfile.ZipFile(io.BytesIO(kernel.read('SOURCE/KERNEL/SOURCES.ZIP'))) as src:
            (P/'boot.asm').write_bytes(src.read('boot/boot.asm'))
        subprocess.run(['nasm','-dISFAT12','boot.asm','-oboot.bin'],cwd=P,check=True)
        files={'KERNEL.SYS':kernel.read('BIN/KERNL86N.SYS'),'COMMAND.COM':shell.read('BIN/COMMAND.COM'),
            'FDCONFIG.SYS':b'!LASTDRIVE=A\r\n!SHELL=A:\\COMMAND.COM A:\\ /E:512 /P=A:\\AUTOEXEC.BAT\r\n',
            'AUTOEXEC.BAT':b'@ECHO OFF\r\nPROMPT $P$G\r\nECHO Field Station 32 DOS disk ready.\r\nECHO Type EVERYBIT to play Absolute 64 Life and Tennis.\r\n',
            'README.TXT':b'Field Station 32 FreeDOS disk\r\n\r\nEVERYBIT is the bundled Absolute 64 game. Type EVERYBIT or A64 to play.\r\nEnter steps Life. T selects CPU Tennis. Space serves. H shows the history.\r\nPress Q to return to DOS.\r\n\r\nTry FSFETCH, VER, DIR, or ECHO HELLO > NOTE.TXT followed by TYPE NOTE.TXT.\r\n'}
    for name in ("EVERYBIT.COM", "A64.BAT", "FSFETCH.COM"):
        files[name]=(P/name).read_bytes()
    disk=bytearray(1474560);disk[:512]=(P/'boot.bin').read_bytes()
    disk[3:11]=b'FS32DOS '
    struct.pack_into('<HBHBHHBHHHII',disk,11,512,8,1,2,224,2880,240,9,18,2,0,0)
    disk[36:62]=struct.pack('<BBBI11s8s',0,0,41,0x32335346,b'FIELD DOS  ',b'FAT12   ')
    fat=bytearray(9*512);fat[:3]=bytes([240,255,255])
    cluster=2
    for i,(name,body) in enumerate(files.items()):
        stem,ext=name.split('.'); offset=19*512+32*i
        disk[offset:offset+11]=(stem.ljust(8)+ext.ljust(3)).encode()
        struct.pack_into('<HHHI',disk,offset+22,0,0x5a21,cluster,len(body))
        where=(33+8*(cluster-2))*512;disk[where:where+len(body)]=body
        length=(len(body)+4095)//4096
        for j in range(length):
            n=cluster*3//2;v=cluster+1 if j<length-1 else 0xfff
            if cluster&1:fat[n]=(fat[n]&15)|((v&15)<<4);fat[n+1]=v>>4
            else:fat[n]=v&255;fat[n+1]=(fat[n+1]&240)|(v>>8)
            cluster+=1
    disk[512:5120]=fat;disk[5120:9728]=fat
    return disk
if __name__=='__main__':(P/'field.img').write_bytes(media())
