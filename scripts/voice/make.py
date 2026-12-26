import re,json,hashlib,subprocess,os,sys
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
R='/home/claude/motorprint/frontend/'
s=open(R+'src/lib/i18n-strings.ts').read()
def block(m):
    st=s.index(m);return dict((k,json.loads('"'+v+'"')) for k,v in re.findall(r'^\s*"([^"]+)":\s*"((?:[^"\\]|\\.)*)"',s[st:s.index("\n}",st)],re.M))
K=["task.tap.say","task.openclose.say","task.pronation.say","task.tremor_rest.say","task.tremor_postural.say","task.voice.say","exam.startingIn","exam.go","exam.stopNow","test.go","test.stopWell"]
L=[("en","const en = {","af_heart","en-us"),("es","const es: Dict = {","ef_dora","es"),("hi","const hi: Dict = {","hf_alpha","hi")]
NUM={"en":["one","two"],"es":["uno","dos"],"hi":["एक","दो"]}
k=Kokoro('/tmp/kokoro/kokoro-v1.0.int8.onnx','/tmp/kokoro/voices-v1.0.bin')
out=R+'public/voice/';os.makedirs(out,exist_ok=True)
man={}
for code,m,voice,lang in L:
    d=block(m);man[code]={}
    items=[(d[x],d[x]) for x in K]+[(d["task.tap.say"]+" "+d["exam.startingIn"],)*2]+[("1",NUM[code][0]),("2",NUM[code][1])]
    for key,txt in items:
        if key in man[code]:continue
        a,sr=k.create(txt+("" if txt[-1] in ".।?!" else "."),voice=voice,speed=0.95,lang=lang)
        a=np.asarray(a);n=code+'-'+hashlib.sha1(key.encode()).hexdigest()[:8]+'.mp3'
        sf.write('/tmp/kokoro/t.wav',a,sr)
        subprocess.run(['ffmpeg','-y','-loglevel','error','-i','/tmp/kokoro/t.wav','-af','silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-17:TP=-2,apad=pad_dur=0.08','-ar','24000','-b:a','48k',out+n],check=True)
        man[code][key]=n;print(code,round(len(a)/sr,1),key[:60])
open(R+'src/lib/exam/voiceLines.ts','w').write('/** Recorded instructions (Kokoro-82M, Apache-2.0): af_heart in English, ef_dora in Spanish, hf_alpha in Hindi. Made by scripts/voice/make.py; rerun it when these lines change. */\nexport const VOICE_LINES: Record<string, Record<string, string>> = '+json.dumps(man,ensure_ascii=False,indent=2)+';\n')
