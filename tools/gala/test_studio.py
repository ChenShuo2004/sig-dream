from studio import *
with tempfile.TemporaryDirectory() as t:
    d=Path(t)
    p={**default,'company':'测试公司','year':'2030','title':'年度主角','hold':0.4,'end':1}
    for k in keys: Image.new('RGB',(120,90),'red').save(ref(d,k))
    package(d,p,d)
    for i in range(9):
        g,b=compile_shot(p,i)
        assert len(g)<=10 and sum(g,[])==shots[i]['refs'] and '2027' not in b
        assert len(list(next(d.glob(f'{i+1:02} *')).glob('*.png')))==len(g)
    run('ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:s=320x180:r=25:d=1',clip(d,0))
    run('ffmpeg','-v','error','-f','lavfi','-i','color=s=320x180:r=25:d=12','-f','lavfi','-i','sine=d=12',clip(d,1))
    for i in range(2,9): shutil.copy(clip(d,0),clip(d,i))
    render(d,p,d)
    seconds=json.loads((d/'核验.json').read_text())['seconds']
    assert abs(seconds-23.4)<0.08,seconds
    run('ffmpeg','-v','error','-i',d/'合成.mp4','-ss','3.2','-frames:v','1',d/'sample.png')
    assert Image.open(d/'sample.png').crop((80,724,1110,1010)).getextrema()[0][1]>200
    print('OK',seconds)
