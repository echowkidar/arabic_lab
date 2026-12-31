"""Render the 25 student-desktop lesson images into public/cabins/NN.jpg."""
import math, random, sys
from playwright.sync_api import sync_playwright
from common import *

E = '#10b981'
def doc(body, dark, app, sub):
    bg, fg, card, line, mut = (('#0b1220', '#e8eef7', '#131c2e', '#24304a', '#8a99b5') if dark
                               else ('#f4f6f3', '#14201c', '#ffffff', '#dfe6e1', '#66756e'))
    return f"""<!doctype html><meta charset=utf-8><style>{font_css()}
*{{margin:0;padding:0;box-sizing:border-box}}
:root{{--bg:{bg};--fg:{fg};--card:{card};--line:{line};--mut:{mut};--e:{E}}}
body{{width:1280px;height:720px;overflow:hidden;background:var(--bg);color:var(--fg);font-family:Plex,sans-serif}}
.bar{{height:64px;display:flex;align-items:center;gap:16px;padding:0 32px;border-bottom:1px solid var(--line);background:var(--card)}}
.logo{{width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,#10b981,#047857);color:#fff;font:700 24px Amiri;display:flex;align-items:center;justify-content:center}}
.bar b{{font-size:21px}} .bar span{{color:var(--mut);font-size:17px}} .bar .r{{margin-left:auto;direction:rtl;font-size:21px;color:var(--e);font-weight:600}}
.main{{height:656px;padding:30px 40px;position:relative}}
.card{{background:var(--card);border:1px solid var(--line);border-radius:18px}}
.ar{{font-family:Amiri,serif;direction:rtl}} .p{{font-family:Plex;direction:rtl}}
.c{{display:flex;flex-direction:column;align-items:center;justify-content:center}}
.e{{color:var(--e)}} .m{{color:var(--mut)}}
.pill{{display:inline-block;padding:8px 20px;border-radius:99px;border:1px solid var(--line);font-size:18px}}
.on{{background:var(--e);border-color:var(--e);color:#fff}}
table{{width:100%;border-collapse:collapse;direction:rtl}} td,th{{border-bottom:1px solid var(--line);text-align:center}}
</style><body><div class=bar><div class=logo>ع</div><b>{app}</b><span>{sub[0]}</span><div class="r p">{sub[1]}</div></div><div class=main>{body}</div>"""

LETTERS = 'ا ب ت ث ج ح خ د ذ ر ز س ش ص ض ط ظ ع غ ف ق ك ل م ن ه و ي'.split()
def alphabet(hi, name, word, gloss):
    cells = ''.join(f"<div class='card c ar' style='height:128px;font-size:68px;{'background:var(--e);color:#fff;transform:scale(1.08);box-shadow:0 10px 40px #10b98177' if l==hi else ''}'>{l}</div>" for l in LETTERS)
    return f"""<div style='display:grid;grid-template-columns:repeat(7,1fr);gap:14px;direction:rtl;width:860px;float:right'>{cells}</div>
<div class='card c' style='width:310px;height:554px'><div class=ar style='font-size:170px;color:var(--e);line-height:1.55;height:290px'>{hi}</div>
<div class=p style='font-size:30px'>{name}</div><div class=ar style='font-size:64px;margin-top:8px'>{word}</div><div class=m style='font-size:22px'>{gloss}</div></div>"""

def icon(kind, c=E):
    P = {'book':"<path d='M10 16c14-6 30-4 40 4 10-8 26-10 40-4v62c-14-6-30-4-40 4-10-8-26-10-40-4z'/><path d='M50 20v62'/>",
     'pen':"<path d='M18 82l6-22 44-44 16 16-44 44zM60 24l16 16M24 60l16 16'/>",
     'house':"<path d='M10 48L50 14l40 34M20 42v44h60V42M42 86V60h16v26'/>",
     'door':"<path d='M26 90V12h48v78M16 90h68'/><circle cx='64' cy='52' r='3'/>",
     'sun':"<circle cx='50' cy='50' r='18'/><path d='M50 10v14M50 76v14M10 50h14M76 50h14M22 22l10 10M68 68l10 10M22 78l10-10M68 32l10-10'/>",
     'moon':"<path d='M62 12a40 40 0 1 0 26 58 32 32 0 0 1-26-58z'/>",
     'apple':"<path d='M50 32c-14-14-36-4-32 22 3 20 18 36 32 28 14 8 29-8 32-28 4-26-18-36-32-22zM50 32c0-10 4-18 12-20'/>",
     'water':"<path d='M50 10c18 24 28 38 28 52a28 28 0 0 1-56 0c0-14 10-28 28-52z'/>",
     'chair':"<path d='M30 10v80M30 54h40v36M30 12h8v42'/>"}
    return f"<svg viewBox='0 0 100 100' width='110' height='110' fill='none' stroke='{c}' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'>{P[kind]}</svg>"

def vocab(items):
    n = len(items)
    cards = ''.join(f"<div class='card c' style='height:{270 if n>3 else 500}px'>{icon(k)}<div class=ar style='font-size:{64 if n>3 else 96}px;line-height:1.7'>{a}</div><div class=m style='font-size:22px'>{g}</div></div>" for a,g,k in items)
    return f"<div style='display:grid;grid-template-columns:repeat(3,1fr);gap:24px;direction:rtl;margin-top:{6 if n>3 else 40}px'>{cards}</div>"

def dialogue(lines, title):
    out = ''
    for i,(who,t) in enumerate(lines):
        mine = i % 2
        out += f"<div style='display:flex;justify-content:{'flex-start' if mine else 'flex-end'};margin-bottom:8px'><div class='card' style='padding:5px 26px 0;direction:rtl;{'background:#10b98122;border-color:#10b98166' if mine else ''}'><div class='p e' style='font-size:15px;font-weight:600'>{who}</div><div class=ar style='font-size:31px;line-height:1.6'>{t}</div></div></div>"
    return f"<div class=p style='font-size:30px;font-weight:700;text-align:center;margin:-14px 0 8px'>{title}</div><div style='max-width:960px;margin:auto'>{out}</div>"

def table(title, head, rows, size=38):
    h = ''.join(f"<th class=p style='padding:12px;color:var(--e);font-size:22px'>{x}</th>" for x in head)
    b = ''.join('<tr>' + ''.join(f"<td class=ar style='font-size:{size-4}px;padding:0 10px;line-height:1.7;{'background:#10b98118' if i==1 else ''}'>{x}</td>" for x in r) + '</tr>' for i,r in enumerate(rows))
    return f"<div class=p style='font-size:30px;font-weight:700;text-align:center;margin:-10px 0 12px'>{title}</div><div class=card style='padding:4px 20px'><table><tr>{h}</tr>{b}</table></div>"

def wave(w, h, seed, played=0.0, color='#475569', n=110):
    r = random.Random(seed); bars = ''
    for i in range(n):
        env = 0.25 + 0.75*abs(math.sin(i*0.17+seed))*(0.4+0.6*r.random())
        bh = max(4, h*env); x = i*w/n
        bars += f"<rect x='{x:.1f}' y='{(h-bh)/2:.1f}' width='{w/n*0.6:.1f}' height='{bh:.1f}' rx='3' fill='{E if i/n<played else color}'/>"
    return f"<svg width='{w}' height='{h}'>{bars}</svg>"

def player(title, sentence, gloss, seed, played):
    return f"""<div class='card c' style='height:596px;gap:26px'><div class=p style='font-size:32px;font-weight:700'>{title}</div>
<div class=ar style='font-size:54px'>{sentence}</div><div class=m style='font-size:21px'>{gloss}</div>{wave(1000,150,seed,played)}
<div style='display:flex;gap:24px;align-items:center'><span class=pill>0.75×</span><div class='c' style='width:92px;height:92px;border-radius:50%;background:var(--e)'><svg width=40 height=40 viewBox='0 0 40 40' fill='#fff'><rect x=9 y=7 width=8 height=26 rx=2 /><rect x=23 y=7 width=8 height=26 rx=2 /></svg></div><span class='pill on'>1×</span></div>
<div class=m style='font-size:20px;font-variant-numeric:tabular-nums'>00:{int(48*played):02d} / 00:48</div></div>"""

def reading(title, text, q, opts):
    o = ''.join(f"<div class='card p' style='padding:10px 18px;margin-top:12px;font-size:24px;{'border-color:var(--e);background:#10b98122' if i==0 else ''}'>{x}</div>" for i,x in enumerate(opts))
    return f"""<div class=card style='float:right;width:790px;height:596px;padding:30px 44px;direction:rtl'><div class='p e' style='font-size:27px;font-weight:700'>{title}</div><div class=ar style='font-size:42px;line-height:2.15;margin-top:8px'>{text}</div></div>
<div class=card style='width:386px;height:596px;padding:28px;direction:rtl'><div class=p style='font-size:25px;font-weight:600'>{q}</div>{o}</div>"""

def dictation(typed, total, num, seed):
    caret = '<span style="display:inline-block;width:3px;height:44px;background:var(--e)"></span>'
    lines = ''
    for i in range(total):
        txt = typed[i] if i < len(typed) else ''
        cur = caret if i == len(typed) - 1 else ''
        no = '١٢٣'[i]
        lines += f"<div class=ar style='border-bottom:2px dashed var(--line);height:84px;font-size:46px;display:flex;align-items:center;gap:16px'><span class='p e' style='font-size:22px'>{no}</span>{txt}{cur}</div>"
    return f"""<div class=p style='font-size:31px;font-weight:700;text-align:center'>الإِمْلَاء — الدَّرْسُ {num}</div>
<div class=card style='margin:18px 0;padding:18px 30px;display:flex;align-items:center;gap:24px'><div class=c style='width:62px;height:62px;border-radius:50%;background:var(--e)'><svg width=26 height=26 fill='#fff'><path d='M6 3l17 10L6 23z'/></svg></div>{wave(980,58,seed,0.62,n=130)}</div>
<div class=card style='padding:10px 40px 30px;direction:rtl'>{lines}</div>"""

def countries(sel):
    data = [('مِصْر','القَاهِرَة'),('السُّعُودِيَّة','الرِّيَاض'),('الأُرْدُنّ','عَمَّان'),('المَغْرِب','الرِّبَاط'),('العِرَاق','بَغْدَاد'),('عُمَان','مَسْقَط'),('تُونِس','تُونِس'),('قَطَر','الدَّوْحَة')]
    cards = ''.join(f"<div class='card' style='padding:16px 30px;direction:rtl;display:flex;align-items:center;gap:20px;{'border-color:var(--e);background:#10b98122' if i==sel else ''}'><div class='c e p' style='width:52px;height:52px;border-radius:14px;border:2px solid var(--e);font-size:24px'>{'١٢٣٤٥٦٧٨'[i]}</div><div class=ar style='font-size:44px;font-weight:700'>{c}</div><div class='m ar' style='margin-right:auto;font-size:34px'>{cap}</div></div>" for i,(c,cap) in enumerate(data))
    return f"<div class=p style='font-size:30px;font-weight:700;text-align:center;margin:-8px 0 16px'>الدُّوَلُ العَرَبِيَّةُ وَعَوَاصِمُهَا</div><div style='display:grid;grid-template-columns:1fr 1fr;gap:16px;direction:rtl'>{cards}</div>"

def calligraphy(letter, forms, name, word):
    f = ''.join(f"<div class='card c' style='height:150px'><div class=ar style='font-size:76px;line-height:1.3'>{x}</div><div class='m p' style='font-size:17px'>{y}</div></div>" for x,y in zip(forms, ['مُنْفَرِد','أَوَّل','وَسَط','آخِر']))
    return f"""<div class=p style='font-size:29px;font-weight:700;text-align:center;margin:-10px 0 14px'>الخَطُّ العَرَبِيُّ — حَرْفُ {name}</div>
<div style='display:grid;grid-template-columns:repeat(4,1fr);gap:18px;direction:rtl'>{f}</div>
<div class=card style='margin-top:20px;height:362px;position:relative;background-image:repeating-linear-gradient(transparent 0 59px,var(--line) 59px 60px)'>
<div class=p style='font-weight:700;position:absolute;right:80px;top:20px;line-height:1.6;font-size:170px;color:var(--fg)'>{word}</div><div class=p style='font-weight:700;position:absolute;left:100px;top:20px;line-height:1.6;font-size:170px;color:transparent;-webkit-text-stroke:2px var(--e)'>{word}</div></div>"""

def recording(sentence, secs, seed):
    return f"""<div class='card c' style='height:596px;gap:22px'><span class=pill style='border-color:#ef4444;color:#ef4444'>● REC&nbsp; 00:{secs:02d}</span>
<div class=m style='font-size:21px'>Read the sentence aloud</div><div class=ar style='font-size:70px'>{sentence}</div>{wave(960,170,seed,0.7,n=96)}
<div class=c style='width:104px;height:104px;border-radius:50%;border:5px solid #ef4444'><div style='width:44px;height:44px;border-radius:9px;background:#ef4444'></div></div></div>"""

def quiz(q, word, opts, right, n):
    o = ''.join(f"<div class='card c ar' style='height:128px;font-size:52px;{'background:var(--e);color:#fff;border-color:var(--e)' if i==right else ''}'>{x}</div>" for i,x in enumerate(opts))
    return f"""<div style='display:flex;justify-content:space-between' class=m><span style='font-size:20px'>Question {n} of 10</span><span style='font-size:20px'>Score {n-2}</span></div>
<div style='height:10px;border-radius:9px;background:var(--line);margin:10px 0 24px'><div style='width:{n*10}%;height:10px;border-radius:9px;background:var(--e)'></div></div>
<div class='card c' style='height:240px'><div class=p style='font-size:28px'>{q}</div><div class=ar style='font-size:88px;line-height:1.5'>{word}</div></div>
<div style='display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:22px;direction:rtl'>{o}</div>"""

def clock(h, phrase):
    ticks = ''.join(f"<text x='{150+112*math.sin(i*math.pi/6):.0f}' y='{160-112*math.cos(i*math.pi/6):.0f}' text-anchor='middle' font-size='30' font-family='Amiri' fill='var(--fg)'>{''.join('٠١٢٣٤٥٦٧٨٩'[int(c)] for c in str(i))}</text>" for i in range(1,13))
    a = h*math.pi/6
    svg = f"<svg width=420 height=420 viewBox='0 0 300 300'><circle cx=150 cy=150 r=140 fill='var(--card)' stroke='{E}' stroke-width=6 />{ticks}<path d='M150 150L{150+64*math.sin(a):.0f} {150-64*math.cos(a):.0f}' stroke='var(--fg)' stroke-width=8 stroke-linecap='round'/><path d='M150 150L150 60' stroke='{E}' stroke-width=5 stroke-linecap='round'/><circle cx=150 cy=150 r=7 fill='{E}'/></svg>"
    return f"<div style='display:flex;align-items:center;justify-content:space-around;height:590px;direction:rtl'><div class=c><div class=p style='font-size:40px;font-weight:700'>كَمِ السَّاعَةُ؟</div><div class=ar style='font-size:58px;color:var(--e);margin-top:30px'>{phrase}</div></div>{svg}</div>"

def colors():
    data=[('أَحْمَر','red','#ef4444'),('أَزْرَق','blue','#3b82f6'),('أَخْضَر','green','#10b981'),('أَصْفَر','yellow','#facc15'),('أَبْيَض','white','#f8fafc'),('أَسْوَد','black','#111827')]
    return "<div class=p style='font-size:31px;font-weight:700;text-align:center;margin-bottom:18px'>الأَلْوَان</div><div style='display:grid;grid-template-columns:repeat(3,1fr);gap:22px;direction:rtl'>" + ''.join(f"<div class=card style='overflow:hidden;height:250px'><div style='height:130px;background:{h};border-bottom:1px solid var(--line)'></div><div class=c><div class=ar style='font-size:50px;line-height:1.5'>{a}</div><div class=m style='font-size:18px'>{g}</div></div></div>" for a,g,h in data) + '</div>'

L = 'Arabic Lab'
CONJ_H = ['الضَّمِير','المَاضِي','المُضَارِع']
pages = [
 (alphabet('ج','حَرْفُ الجِيم','جَمَل','camel'), 1, ('Alphabet','الحُرُوفُ العَرَبِيَّة')),
 (vocab([('كِتَاب','book','book'),('قَلَم','pen','pen'),('بَيْت','house','house'),('بَاب','door','door'),('كُرْسِيّ','chair','chair'),('شَمْس','sun','sun')]), 0, ('Vocabulary · Unit 2','المُفْرَدَات')),
 (dialogue([('الزَّبُون','السَّلَامُ عَلَيْكُمْ'),('البَائِع','وَعَلَيْكُمُ السَّلَامُ، أَهْلًا وَسَهْلًا'),('الزَّبُون','بِكَمْ هَذَا التُّفَّاحُ؟'),('البَائِع','الكِيلُو بِعَشَرَةِ رِيَالَاتٍ'),('الزَّبُون','أُرِيدُ كِيلُو وَاحِدًا، مِنْ فَضْلِكَ')],'حِوَار: فِي السُّوق'), 1, ('Dialogue','المُحَادَثَة')),
 (table('تَصْرِيفُ الفِعْلِ «كَتَبَ»', CONJ_H, [['أَنَا','كَتَبْتُ','أَكْتُبُ'],['نَحْنُ','كَتَبْنَا','نَكْتُبُ'],['أَنْتَ','كَتَبْتَ','تَكْتُبُ'],['أَنْتِ','كَتَبْتِ','تَكْتُبِينَ'],['هُوَ','كَتَبَ','يَكْتُبُ'],['هِيَ','كَتَبَتْ','تَكْتُبُ'],['هُمْ','كَتَبُوا','يَكْتُبُونَ']]), 0, ('Grammar','الصَّرْف')),
 (player('الاِسْتِمَاع: يَوْمِي','أَشْرَبُ القَهْوَةَ فِي الصَّبَاحِ','I drink coffee in the morning',3,0.45), 1, ('Listening','الاِسْتِمَاع')),
 (reading('بَيْتِي','هَذَا بَيْتِي. بَيْتِي صَغِيرٌ وَجَمِيلٌ. فِيهِ ثَلَاثُ غُرَفٍ وَحَدِيقَةٌ. أَبِي مُدَرِّسٌ، وَأُمِّي طَبِيبَةٌ. أَنَا طَالِبٌ فِي الجَامِعَةِ. أَدْرُسُ اللُّغَةَ العَرَبِيَّةَ كُلَّ يَوْمٍ.','كَمْ غُرْفَةً فِي البَيْتِ؟',['ثَلَاثُ غُرَفٍ','غُرْفَتَانِ','أَرْبَعُ غُرَفٍ']), 0, ('Reading','القِرَاءَة')),
 (dictation(['ذَهَبَ الوَلَدُ إِلَى المَدْرَسَةِ','القَلَمُ عَلَى المَكْتَبِ'],3,'الرَّابِع',5), 1, ('Dictation','الإِمْلَاء')),
 (countries(1), 1, ('Culture','الثَّقَافَة')),
 (calligraphy('ع',['ع','عـ','ـعـ','ـع'],'العَيْن','عِلْم'), 0, ('Calligraphy','الخَطّ')),
 (recording('أَنَا أُحِبُّ اللُّغَةَ العَرَبِيَّةَ',14,8), 1, ('Speaking practice','التَّعْبِير')),
 (quiz('مَا ضِدُّ هَذِهِ الكَلِمَةِ؟','كَبِير',['صَغِير','طَوِيل','جَدِيد','قَرِيب'],0,6), 1, ('Quiz','الاِخْتِبَار')),
 (clock(3,'السَّاعَةُ الثَّالِثَةُ'), 0, ('Telling the time','الوَقْت')),
 (colors(), 0, ('Vocabulary · Colours','المُفْرَدَات')),
 (table('الأَعْدَادُ مِنْ ١ إِلَى ٦', ['الرَّقْم','العَدَد'], [['١','وَاحِد'],['٢','اِثْنَان'],['٣','ثَلَاثَة'],['٤','أَرْبَعَة'],['٥','خَمْسَة'],['٦','سِتَّة']], 44), 1, ('Numbers','الأَعْدَاد')),
 (vocab([('تُفَّاحَة','apple','apple'),('مَاء','water','water'),('قَمَر','moon','moon')]), 1, ('Flashcards','البِطَاقَات')),
 (alphabet('ش','حَرْفُ الشِّين','شَمْس','sun'), 0, ('Alphabet','الحُرُوفُ العَرَبِيَّة')),
 (dialogue([('أَحْمَد','صَبَاحُ الخَيْرِ'),('سَارَة','صَبَاحُ النُّورِ'),('أَحْمَد','كَيْفَ حَالُكِ؟'),('سَارَة','أَنَا بِخَيْرٍ، وَالحَمْدُ لِلَّهِ'),('أَحْمَد','مَعَ السَّلَامَةِ')],'حِوَار: التَّحِيَّة'), 0, ('Dialogue','المُحَادَثَة')),
 (table('الجُمْلَةُ الاِسْمِيَّةُ', ['المُبْتَدَأ','الخَبَر','الجُمْلَة'], [['الكِتَابُ','جَدِيدٌ','الكِتَابُ جَدِيدٌ'],['البَيْتُ','كَبِيرٌ','البَيْتُ كَبِيرٌ'],['الطَّالِبَةُ','مُجْتَهِدَةٌ','الطَّالِبَةُ مُجْتَهِدَةٌ'],['المَاءُ','بَارِدٌ','المَاءُ بَارِدٌ'],['الدَّرْسُ','سَهْلٌ','الدَّرْسُ سَهْلٌ']], 42), 1, ('Grammar','النَّحْو')),
 (player('الاِسْتِمَاع: فِي المَكْتَبَةِ','أَقْرَأُ كِتَابًا فِي المَكْتَبَةِ','I am reading a book in the library',11,0.7), 0, ('Listening','الاِسْتِمَاع')),
 (table('أَيَّامُ الأُسْبُوعِ', ['اليَوْم','Day'], [['الأَحَد','Sunday'],['الاِثْنَيْن','Monday'],['الثُّلَاثَاء','Tuesday'],['الأَرْبِعَاء','Wednesday'],['الخَمِيس','Thursday'],['الجُمُعَة','Friday'],['السَّبْت','Saturday']], 36), 1, ('Vocabulary','الأَيَّام')),
 (calligraphy('ه',['ه','هـ','ـهـ','ـه'],'الهَاء','نَهْر'), 1, ('Calligraphy','الخَطّ')),
 (quiz('اِخْتَرِ الكَلِمَةَ العَرَبِيَّةَ','school',['مَكْتَبَة','مَدْرَسَة','جَامِعَة','مَسْجِد'],1,8), 0, ('Quiz','الاِخْتِبَار')),
 (recording('صَبَاحُ الخَيْرِ يَا أُسْتَاذ',7,21), 0, ('Speaking practice','التَّعْبِير')),
 (reading('فِي الجَامِعَةِ','أَذْهَبُ إِلَى الجَامِعَةِ صَبَاحًا. فِي الجَامِعَةِ مَكْتَبَةٌ كَبِيرَةٌ. أَقْرَأُ فِيهَا الكُتُبَ العَرَبِيَّةَ. أُسْتَاذِي لَطِيفٌ، وَزُمَلَائِي مُجْتَهِدُونَ.','أَيْنَ يَقْرَأُ الطَّالِبُ؟',['فِي المَكْتَبَةِ','فِي البَيْتِ','فِي السُّوقِ']), 1, ('Reading','القِرَاءَة')),
 (countries(3), 0, ('Culture','الثَّقَافَة')),
]
assert len(pages) == 25
only = [int(x) for x in sys.argv[1:]]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--allow-file-access-from-files'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    for i, (body, dark, sub) in enumerate(pages, 1):
        if only and i not in only: continue
        f = CACHE / 'lesson.html'
        f.write_text(doc(body, dark, L, sub), encoding='utf-8')
        pg.goto(f.as_uri()); pg.evaluate('document.fonts.ready')
        pg.wait_for_timeout(150)
        pg.screenshot(path=str(CABINS / f'{i:02d}.jpg'), type='jpeg', quality=90)
    b.close()
from PIL import Image
sheet = Image.new('RGB', (1600, 1125), 'black')
for i in range(25):
    sheet.paste(Image.open(CABINS / f'{i+1:02d}.jpg').resize((320, 180)), ((i % 5) * 320, (i // 5) * 225))
sheet.save(CACHE / 'sheet.jpg', quality=85)
