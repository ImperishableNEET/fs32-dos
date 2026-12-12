/* FS32 fast decode for common 8086 instructions. The upstream decoder handles
 * every other instruction, prefixed instructions and unusual addressing modes. */
#define G ((unsigned short *)(mem+REGS_BASE))
#define B (mem+REGS_BASE)
static inline unsigned char *regptr(unsigned r, unsigned word) {
    return B+(word ? 2*r : (r<4 ? 2*r : 2*(r-4)+1));
}
static inline unsigned operand(unsigned char *p, unsigned word) {
    return word ? *(unsigned short*)p : *p;
}
static inline void assign(unsigned char *p, unsigned word, unsigned val) {
    if(word) *(unsigned short*)p=val; else *p=val;
}
static inline void push16(unsigned x) {
    G[REG_SP]-=2;*(unsigned short*)(mem+16*G[REG_SS]+G[REG_SP])=x;
}
static inline unsigned pop16(void) {
    unsigned v=*(unsigned short*)(mem+16*G[REG_SS]+G[REG_SP]);G[REG_SP]+=2;return v;
}
/* Mirrors the conventional FLAGS byte layout used by upstream 8086tiny. */
static inline unsigned alu8086(unsigned kind,unsigned a,unsigned b,unsigned word) {
    const unsigned mask=word ? 65535:255, sign=word ? 32768:128;
    unsigned v,carry=B[FLAG_CF];
    switch(kind) {
    case 0: v=a+b;break;
    case 1: v=a|b;break;
    case 2: v=a+b+carry;break;
    case 3: v=a-b-carry;break;
    case 4: v=a&b;break;
    case 5: case 7: v=a-b;break;
    default:v=a^b;break;
    }
    unsigned shortv=v&mask;
    if(kind==1||kind==4||kind==6){B[FLAG_CF]=B[FLAG_OF]=0;}
    else{
      B[FLAG_CF]=v>mask;B[FLAG_AF]=!!((a^b^v)&16);
      unsigned overflow=(kind==0||kind==2)?~(a^b):(a^b);
      B[FLAG_OF]=!!(overflow&(a^v)&sign);
    }
    B[FLAG_ZF]=shortv==0;B[FLAG_SF]=!!(shortv&sign);
    B[FLAG_PF]=bios_table_lookup[TABLE_PARITY_FLAG][shortv&255];
    return shortv;
}
static inline int fast_exec(unsigned char *p){
    if(seg_override_en||rep_override_en)return 0;
    unsigned op=p[0],r=op&7,len=1,word=op&1;
    if(op>=0x50&&op<=0x57){if(r==4)return 0;push16(G[r]);}
    else if(op>=0x58&&op<=0x5f)G[r]=pop16();
    else if(op>=0xb0&&op<=0xbf){word=(op>>3)&1;assign(regptr(r,word),word,operand(p+1,word));len=2+word;}
    else if(op>=0x40&&op<=0x4f){
        unsigned old=B[FLAG_CF];G[r]=alu8086(op&8?5:0,G[r],1,1);B[FLAG_CF]=old;
    }else if(op>=0x70&&op<=0x7f){
        unsigned cond;
        switch((op>>1)&7){
        case 0:cond=B[FLAG_OF];break;
        case 1:cond=B[FLAG_CF];break;
        case 2:cond=B[FLAG_ZF];break;
        case 3:cond=B[FLAG_ZF]|B[FLAG_CF];break;
        case 4:cond=B[FLAG_SF];break;
        case 5:cond=B[FLAG_PF];break;
        case 6:cond=B[FLAG_SF]^B[FLAG_OF];break;
        default:cond=B[FLAG_ZF]|(B[FLAG_SF]^B[FLAG_OF]);break;
        }
        len=2;if(cond^(op&1))len+=(signed char)p[1];
    }else if(op==0xeb){len=2+(signed char)p[1];}
    else if(op==0xe9){len=3+*(short*)(p+1);}
    else if(op==0xe8){push16(reg_ip+3);len=3+*(short*)(p+1);}
    else if(op==0xc3){reg_ip=pop16();return 1;}
    else if(op==0xc2){reg_ip=pop16();G[REG_SP]+=*(unsigned short*)(p+1);return 1;}
    else if(op==0x06||op==0x0e||op==0x16||op==0x1e){push16(G[8+(op>>3)]);}
    else if(op==0x07||op==0x17||op==0x1f){G[8+(op>>3)]=pop16();}
    else if((op>=0x88&&op<=0x8e&&op!=0x8d)||(op<0x40&&(op&7)<4)||
        (op>=0x80&&op<=0x85)||op==0xc6||op==0xc7) {
        unsigned m=p[1],mode=m>>6,rm=m&7,reg=(m>>3)&7;
        unsigned char *src,*dst;
        if(op==0x8c||op==0x8e)word=1;
        src=regptr(reg,word);len=2;
        if(mode==3)dst=regptr(rm,word);
        else{
            unsigned base,seg=G[REG_DS];
            switch(rm){
            case 0:base=G[3]+G[6];break;
            case 1:base=G[3]+G[7];break;
            case 2:base=G[5]+G[6];seg=G[REG_SS];break;
            case 3:base=G[5]+G[7];seg=G[REG_SS];break;
            case 4:base=G[6];break;
            case 5:base=G[7];break;
            case 6:if(!mode){base=*(unsigned short*)(p+2);len+=2;}else{base=G[5];seg=G[REG_SS];}break;
            default:base=G[3];break;
            }
            if(mode==1){base+=(signed char)p[2];len++;}
            if(mode==2){base+=*(short*)(p+2);len+=2;}
            dst=mem+16*seg+(unsigned short)base;
        }
        if(op==0x8c||op==0x8e){if(reg>3)return 0;if(op==0x8c)assign(dst,1,G[8+reg]);else G[8+reg]=operand(dst,1);}
        else if(op==0xc6||op==0xc7){assign(dst,word,operand(p+len,word));len+=1+word;}
        else if(op>=0x80&&op<=0x83){
            unsigned val=op==0x83 ? (unsigned short)(signed char)p[len] : operand(p+len,word);
            len+=1+(op==0x81);
            unsigned v=alu8086(reg,operand(dst,word),val,word);if(reg!=7)assign(dst,word,v);
        }else if(op==0x84||op==0x85)alu8086(4,operand(dst,word),operand(src,word),word);
        else{
            if(op&2){unsigned char*t=src;src=dst;dst=t;}
            if(op>=0x88)assign(dst,word,operand(src,word));
            else{unsigned k=op>>3,v=alu8086(k,operand(dst,word),operand(src,word),word);if(k!=7)assign(dst,word,v);}
        }
    }else return 0;
    reg_ip+=len;
    return 1;
}
