import type { LucideIcon } from 'lucide-react';
import {
  LayoutGrid, Eye, Phone, RadioTower, Library, Inbox, Clapperboard, Users,
  LogIn, Hand, Mic, Lock, AudioWaveform, BookOpen, Video, BadgeCheck,
} from 'lucide-react';
import type { Language } from '../types';

/** One string in all three UI languages. */
export type L = { en: string; ar: string; ur: string };
export const pick = (l: L, lang: Language) => l[lang] || l.en;

export interface HelpSection {
  id: string;
  icon: LucideIcon;
  title: L;
  summary: L;
  steps: L[];
  tip?: L;
}

export const helpUi = {
  title: { en: 'Help & user guide', ar: 'المساعدة ودليل الاستخدام', ur: 'مدد اور یوزر گائیڈ' },
  subtitle: {
    en: 'Step-by-step instructions for everything in the lab.',
    ar: 'تعليمات خطوة بخطوة لكل ما في المختبر.',
    ur: 'لیب کی ہر سہولت کے لیے مرحلہ وار ہدایات۔',
  },
  forProfessor: { en: 'For professors', ar: 'للأستاذ', ur: 'پروفیسر کے لیے' },
  forStudent: { en: 'For students', ar: 'للطلاب', ur: 'طلبہ کے لیے' },
  search: { en: 'Search help', ar: 'ابحث في المساعدة', ur: 'مدد میں تلاش کریں' },
  noResults: {
    en: 'No topics match your search.',
    ar: 'لا توجد مواضيع مطابقة لبحثك.',
    ur: 'آپ کی تلاش سے کوئی موضوع نہیں ملا۔',
  },
  topics: { en: 'Topics', ar: 'المواضيع', ur: 'موضوعات' },
  tip: { en: 'Tip', ar: 'نصيحة', ur: 'مشورہ' },
  open: { en: 'Help', ar: 'المساعدة', ur: 'مدد' },
  close: { en: 'Close help', ar: 'إغلاق المساعدة', ur: 'مدد بند کریں' },
} satisfies Record<string, L>;

export const professorHelp: HelpSection[] = [
  {
    id: 'dashboard',
    icon: LayoutGrid,
    title: { en: 'The cabin dashboard', ar: 'لوحة الكبائن', ur: 'کیبن ڈیش بورڈ' },
    summary: {
      en: 'Every student cabin appears as a card, so you can see the whole class at a glance.',
      ar: 'تظهر كل كابينة كبطاقة، فترى الفصل كله بنظرة واحدة.',
      ur: 'ہر کیبن ایک کارڈ کی شکل میں نظر آتا ہے، تاکہ پوری کلاس ایک نظر میں دکھائی دے۔',
    },
    steps: [
      {
        en: 'Each card shows the student name, a status badge (Online, Offline or In call), a live preview of the screen and a microphone level bar.',
        ar: 'تعرض كل بطاقة اسم الطالب وحالته (متصل، غير متصل، في مكالمة) ومعاينة مباشرة للشاشة ومؤشر مستوى الميكروفون.',
        ur: 'ہر کارڈ پر طالب علم کا نام، اسٹیٹس (آن لائن، آف لائن یا کال میں)، اسکرین کا لائیو منظر اور مائیکروفون کی آواز کا پیمانہ ہوتا ہے۔',
      },
      {
        en: 'The boxes at the top count cabins that are online, speaking or have a raised hand.',
        ar: 'تعرض المربعات في الأعلى عدد الكبائن المتصلة والتي تتحدث والتي رفعت يدها.',
        ur: 'اوپر کے خانے بتاتے ہیں کہ کتنے کیبن آن لائن ہیں، کتنے بول رہے ہیں اور کتنوں نے ہاتھ اٹھایا ہے۔',
      },
      {
        en: 'Use the search box to find a student or cabin number, and the filter buttons (All, Online, Speaking, Hands raised, In call) to narrow the list.',
        ar: 'استخدم مربع البحث للعثور على طالب أو رقم كابينة، وأزرار التصفية (الكل، متصل، يتحدث، أيدٍ مرفوعة، في مكالمة) لتضييق القائمة.',
        ur: 'سرچ باکس سے کسی طالب علم یا کیبن نمبر کو تلاش کریں، اور فلٹر بٹن (سب، آن لائن، بول رہے ہیں، ہاتھ اٹھائے، کال میں) سے فہرست مختصر کریں۔',
      },
      {
        en: 'When a student raises a hand, an orange bar appears at the top. Click the cabin in that bar to start a video call with the student: the hand then goes down by itself. The tick next to it lowers the hand without a call.',
        ar: 'عندما يرفع طالب يده يظهر شريط برتقالي في الأعلى. اضغط على الكابينة فيه لبدء مكالمة فيديو معه، فتنزل اليد تلقائيًا. وعلامة الصح بجانبها تُنزل اليد دون مكالمة.',
        ur: 'جب کوئی طالب علم ہاتھ اٹھاتا ہے تو اوپر نارنجی پٹی ظاہر ہوتی ہے۔ اس میں کیبن پر کلک کریں تو اس سے ویڈیو کال شروع ہو جائے گی اور ہاتھ خود نیچے ہو جائے گا۔ ساتھ والا ٹِک کا نشان کال کے بغیر ہاتھ نیچے کر دیتا ہے۔',
      },
    ],
    tip: {
      en: 'A cabin shows "Not signed in" until a student logs in on that computer.',
      ar: 'تظهر الكابينة «لم يسجّل الدخول» حتى يسجّل طالب الدخول على ذلك الحاسوب.',
      ur: 'جب تک اس کمپیوٹر پر کوئی طالب علم لاگ ان نہ کرے، کیبن پر "لاگ ان نہیں" لکھا رہتا ہے۔',
    },
  },
  {
    id: 'live-view',
    icon: Eye,
    title: { en: 'Watching a cabin (live view)', ar: 'مراقبة كابينة (العرض المباشر)', ur: 'کیبن کی نگرانی (لائیو ویو)' },
    summary: {
      en: 'See a student\'s screen and listen to their microphone without interrupting them.',
      ar: 'شاهد شاشة الطالب واستمع إلى ميكروفونه دون مقاطعته.',
      ur: 'طالب علم کو روکے بغیر اس کی اسکرین دیکھیں اور اس کا مائیکروفون سنیں۔',
    },
    steps: [
      {
        en: 'Click "Monitor" on a cabin card, or click its screen preview. The student is not notified.',
        ar: 'اضغط «مراقبة» على بطاقة الكابينة أو على معاينة شاشتها. لا يتلقى الطالب أي إشعار.',
        ur: 'کیبن کارڈ پر "نگرانی" یا اسکرین کے منظر پر کلک کریں۔ طالب علم کو اس کی اطلاع نہیں ہوتی۔',
      },
      {
        en: 'Use "Listening" to hear or mute the student\'s microphone, and "Show camera" / "Hide camera" for their webcam.',
        ar: 'استخدم زر الاستماع لسماع ميكروفون الطالب أو كتمه، وزر الكاميرا لإظهار كاميرته أو إخفائها.',
        ur: '"سن رہے ہیں" بٹن سے طالب علم کا مائیکروفون سنیں یا بند کریں، اور کیمرہ بٹن سے اس کا ویب کیم دکھائیں یا چھپائیں۔',
      },
      {
        en: 'Use the arrows next to "1 / 40" to move to the previous or next cabin without closing the window.',
        ar: 'استخدم الأسهم بجانب «1 / 40» للانتقال إلى الكابينة السابقة أو التالية دون إغلاق النافذة.',
        ur: '"1 / 40" کے ساتھ والے تیروں سے ونڈو بند کیے بغیر پچھلے یا اگلے کیبن پر جائیں۔',
      },
      {
        en: 'Press "Record" to save what you are watching. Press it again to stop; the video is saved under Recordings.',
        ar: 'اضغط «تسجيل» لحفظ ما تشاهده، واضغطه مرة أخرى للإيقاف؛ يُحفظ الفيديو في «التسجيلات».',
        ur: 'جو دیکھ رہے ہیں اسے محفوظ کرنے کے لیے "ریکارڈ" دبائیں۔ روکنے کے لیے دوبارہ دبائیں؛ ویڈیو "ریکارڈنگز" میں محفوظ ہو جائے گی۔',
      },
      {
        en: '"Start call" opens a call with this student, and "Share file" sends them a file from your Media Library.',
        ar: '«بدء مكالمة» يفتح مكالمة مع هذا الطالب، و«مشاركة ملف» يرسل إليه ملفًا من مكتبة الوسائط.',
        ur: '"کال شروع کریں" سے اس طالب علم کو کال ہوتی ہے، اور "فائل شیئر کریں" سے میڈیا لائبریری کی فائل اسے بھیجی جاتی ہے۔',
      },
    ],
    tip: {
      en: 'Every time you watch, listen or view a webcam, it is written to the Monitoring history (Users → Monitoring history).',
      ar: 'تُسجَّل كل مراقبة أو استماع أو مشاهدة للكاميرا في «سجل المراقبة» (المستخدمون ← سجل المراقبة).',
      ur: 'ہر بار دیکھنا، سننا یا ویب کیم دیکھنا "نگرانی کی تاریخ" میں درج ہوتا ہے (صارفین ← نگرانی کی تاریخ)۔',
    },
  },
  {
    id: 'calls',
    icon: Phone,
    title: { en: 'Video and voice calls', ar: 'مكالمات الفيديو والمكالمات الصوتية', ur: 'ویڈیو اور وائس کال' },
    summary: {
      en: 'Talk to one student privately while the rest of the class continues.',
      ar: 'تحدّث مع طالب واحد على انفراد بينما يواصل باقي الفصل عمله.',
      ur: 'باقی کلاس کا کام جاری رہتے ہوئے کسی ایک طالب علم سے الگ بات کریں۔',
    },
    steps: [
      {
        en: 'On a cabin card, press "Video call" or "Voice call". The call opens automatically on the student\'s side.',
        ar: 'على بطاقة الكابينة اضغط «مكالمة فيديو» أو «مكالمة صوتية». تُفتح المكالمة تلقائيًا عند الطالب.',
        ur: 'کیبن کارڈ پر "ویڈیو کال" یا "وائس کال" دبائیں۔ طالب علم کی طرف کال خود بخود کھل جاتی ہے۔',
      },
      {
        en: 'During the call you can mute your microphone, turn your camera on or off (in a video call) and share your screen. The student sees your screen large with your camera in the corner. Sharing works in a voice call too. Students cannot mute their own microphone.',
        ar: 'أثناء المكالمة يمكنك كتم الميكروفون وتشغيل الكاميرا أو إيقافها (في مكالمة الفيديو) ومشاركة شاشتك. يرى الطالب شاشتك كبيرة وكاميرتك في الزاوية. تعمل المشاركة في المكالمة الصوتية أيضًا. لا يستطيع الطالب كتم ميكروفونه.',
        ur: 'کال کے دوران آپ اپنا مائیکروفون بند کر سکتے ہیں، ویڈیو کال میں کیمرہ آن یا آف کر سکتے ہیں اور اپنی اسکرین شیئر کر سکتے ہیں۔ طالب علم کو آپ کی اسکرین بڑی اور آپ کا کیمرہ کونے میں نظر آتا ہے۔ وائس کال میں بھی اسکرین شیئر ہوتی ہے۔ طالب علم اپنا مائیکروفون بند نہیں کر سکتا۔',
      },
      {
        en: 'Press "Lab Materials" in the call window to see every audio and video file you sent to this student. Press one to play it: you hear it together with the student, can pause it and give instructions.',
        ar: 'اضغط «مواد المختبر» في نافذة المكالمة لرؤية كل الملفات الصوتية والمرئية التي أرسلتها لهذا الطالب. اضغط على ملف لتشغيله: تسمعه مع الطالب ويمكنك إيقافه مؤقتًا وإعطاء التعليمات.',
        ur: 'کال ونڈو میں "لیب مواد" دبائیں تو اس طالب علم کو بھیجی ہوئی تمام آڈیو اور ویڈیو فائلیں نظر آئیں گی۔ کسی فائل کو دبا کر چلائیں: آپ اسے طالب علم کے ساتھ سنیں گے، روک سکیں گے اور ہدایات دے سکیں گے۔',
      },
      {
        en: 'A "Self-paced" file can be controlled by both of you during the call. A "Teacher-led" file is controlled only by you, during the call and after it.',
        ar: 'الملف ذو «تحكم ذاتي» يمكن لكليكما التحكم فيه أثناء المكالمة. أما الملف «بقيادة الأستاذ» فتتحكم فيه أنت وحدك، أثناء المكالمة وبعدها.',
        ur: '"اپنی رفتار" والی فائل کال کے دوران آپ اور طالب علم دونوں کنٹرول کر سکتے ہیں۔ "پروفیسر کنٹرول" والی فائل صرف آپ کنٹرول کرتے ہیں، کال کے دوران بھی اور بعد میں بھی۔',
      },
      {
        en: 'The same list shows the documents you sent. Press one to open it on the student\'s screen: the student sees the place you scroll to, and the call goes on in a small window.',
        ar: 'تعرض القائمة نفسها المستندات التي أرسلتها. اضغط على مستند لفتحه على شاشة الطالب: يرى الطالب الموضع الذي تنتقل إليه، وتستمر المكالمة في نافذة صغيرة.',
        ur: 'اسی فہرست میں بھیجی ہوئی دستاویزات بھی ہیں۔ کسی کو دبائیں تو وہ طالب علم کی اسکرین پر کھل جائے گی: آپ جہاں اسکرول کریں گے اسے وہی نظر آئے گا، اور کال چھوٹی ونڈو میں جاری رہے گی۔',
      },
      {
        en: 'To see the student on the whole screen, press "Full screen" at the top of the call window, or double-click the picture. The buttons go away after three seconds and come back when you move the mouse. Press Esc to go back.',
        ar: 'لرؤية الطالب على كامل الشاشة اضغط «ملء الشاشة» أعلى نافذة المكالمة، أو انقر نقرًا مزدوجًا على الصورة. تختفي الأزرار بعد ثلاث ثوانٍ وتعود عند تحريك الفأرة. اضغط Esc للرجوع.',
        ur: 'طالب علم کو پوری اسکرین پر دیکھنے کے لیے کال ونڈو کے اوپر "فل اسکرین" دبائیں، یا تصویر پر ڈبل کلک کریں۔ بٹن تین سیکنڈ بعد چھپ جاتے ہیں اور ماؤس ہلانے پر واپس آ جاتے ہیں۔ واپس جانے کے لیے Esc دبائیں۔',
      },
      {
        en: 'If the picture covers a file, press the small arrows at the top of the call window to make the call small, then drag it to another place. The small pictures inside the call window can be dragged too.',
        ar: 'إذا غطّت الصورة ملفًا فاضغط السهمين الصغيرين أعلى نافذة المكالمة لتصغيرها، ثم اسحبها إلى مكان آخر. يمكن أيضًا سحب الصور الصغيرة داخل نافذة المكالمة.',
        ur: 'اگر ویڈیو کسی فائل کو ڈھک لے تو کال ونڈو کے اوپر چھوٹے تیر دبا کر کال کو چھوٹا کریں، پھر اسے پکڑ کر دوسری جگہ لے جائیں۔ کال ونڈو کے اندر کی چھوٹی تصویریں بھی کھسکائی جا سکتی ہیں۔',
      },
      {
        en: 'To work in Word or another program during a call: press "Keep on top", then minimise the browser or the lab app. The student stays in a small window in the corner and you go on talking. The desktop app also opens this window by itself when you go to another program.',
        ar: 'للعمل في وورد أو برنامج آخر أثناء المكالمة: اضغط «إبقاء في المقدمة» ثم صغّر المتصفح أو تطبيق المختبر. يبقى الطالب في نافذة صغيرة في الزاوية وتواصل الحديث. ويفتح تطبيق سطح المكتب هذه النافذة تلقائيًا أيضًا عند الانتقال إلى برنامج آخر.',
        ur: 'کال کے دوران ورڈ یا کسی اور پروگرام میں کام کرنے کے لیے: "سب سے اوپر رکھیں" دبائیں، پھر براؤزر یا لیب ایپ کو چھوٹا (minimise) کر دیں۔ طالب علم کونے میں چھوٹی ونڈو میں نظر آتا رہے گا اور بات جاری رہے گی۔ کسی اور پروگرام میں جانے پر ڈیسک ٹاپ ایپ یہ ونڈو خود بھی کھول دیتی ہے۔',
      },
      {
        en: 'If another student calls while you are talking, press "Accept": the first call goes on hold. When the second call ends, the first one comes back by itself. You can also press "Switch to this call".',
        ar: 'إذا اتصل طالب آخر أثناء حديثك فاضغط «قبول»: توضع المكالمة الأولى في الانتظار. عند انتهاء الثانية تعود الأولى تلقائيًا، ويمكنك أيضًا الضغط على «الانتقال إلى هذه المكالمة».',
        ur: 'اگر بات کے دوران کوئی دوسرا طالب علم کال کرے تو "قبول کریں" دبائیں: پہلی کال ہولڈ پر چلی جائے گی۔ دوسری کال ختم ہوتے ہی پہلی خود واپس آ جائے گی۔ آپ "اس کال پر جائیں" بھی دبا سکتے ہیں۔',
      },
      {
        en: 'You can call a student who is recording: the recording goes on. Press "Pause recording" in the call window if your instructions should not be recorded, then "Continue recording".',
        ar: 'يمكنك الاتصال بطالب يسجّل: يستمر التسجيل. اضغط «إيقاف التسجيل مؤقتًا» في نافذة المكالمة إذا لم ترد تسجيل تعليماتك، ثم «متابعة التسجيل».',
        ur: 'آپ ریکارڈنگ کرتے ہوئے طالب علم کو بھی کال کر سکتے ہیں: ریکارڈنگ جاری رہتی ہے۔ اگر آپ کی ہدایات ریکارڈ نہ ہوں تو کال ونڈو میں "ریکارڈنگ وقفہ" دبائیں، پھر "ریکارڈنگ جاری رکھیں"۔',
      },
      {
        en: 'Press "Record" in the call window to record the call: both voices, the cameras and a shared screen. The student sees that the call is being recorded. Press "Stop" or end the call, and the video is saved under Recordings.',
        ar: 'اضغط «تسجيل» في نافذة المكالمة لتسجيلها: الصوتان والكاميرتان والشاشة المشتركة. يرى الطالب أن المكالمة تُسجَّل. اضغط «إيقاف» أو أنهِ المكالمة فيُحفظ الفيديو في «التسجيلات».',
        ur: 'کال ریکارڈ کرنے کے لیے کال ونڈو میں "ریکارڈ کریں" دبائیں: دونوں آوازیں، کیمرے اور شیئر کی گئی اسکرین۔ طالب علم کو نظر آتا ہے کہ کال ریکارڈ ہو رہی ہے۔ "روکیں" دبائیں یا کال ختم کریں، ویڈیو ریکارڈنگز میں محفوظ ہو جاتی ہے۔',
      },
      {
        en: 'Press "Start student\'s recording" to start the Voice Recorder on the student\'s screen. The student sees it running, and your voice and the student\'s voice are recorded together. Both of you can pause it. It ends with "Stop student\'s recording", with "Stop and save" on the student\'s screen, or with the call: the MP3 file is saved in Downloads on the student\'s computer, and it stays on the student\'s screen as a track to practise with.',
        ar: 'اضغط «ابدأ تسجيل الطالب» لتشغيل المسجّل الصوتي على شاشة الطالب. يراه الطالب وهو يعمل، ويُسجَّل صوتك وصوته معًا. يمكن لكليكما إيقافه مؤقتًا. ينتهي بالضغط على «إيقاف تسجيل الطالب»، أو «إيقاف وحفظ» على شاشة الطالب، أو بانتهاء المكالمة: يُحفظ ملف MP3 في مجلد التنزيلات على جهاز الطالب، ويبقى على شاشة الطالب مسارًا يتدرّب عليه.',
        ur: 'طالب علم کی اسکرین پر وائس ریکارڈر چلانے کے لیے "طالب علم کی ریکارڈنگ شروع کریں" دبائیں۔ طالب علم کو ریکارڈر چلتا نظر آئے گا اور آپ دونوں کی آواز ایک ساتھ ریکارڈ ہوگی۔ آپ دونوں اسے وقفہ دے سکتے ہیں۔ یہ "طالب علم کی ریکارڈنگ روکیں"، طالب علم کی اسکرین پر "روکیں اور محفوظ کریں"، یا کال ختم ہونے سے رکتی ہے: MP3 فائل طالب علم کے کمپیوٹر پر ڈاؤن لوڈز میں محفوظ ہو جائے گی، اور طالب علم کی اسکرین پر مشق کے لیے ایک ٹریک کے طور پر رہے گی۔',
      },
      {
        en: 'Press "Student\'s tracks" in the call window or on the cabin card to listen to what is on the student\'s screen, before it is saved: your recording and the student\'s own takes. "Student hears it too" plays the same on the student\'s computer.',
        ar: 'اضغط «مسارات الطالب» في نافذة المكالمة أو على بطاقة المقصورة للاستماع إلى ما على شاشة الطالب قبل حفظه: تسجيلك ومحاولات الطالب. خيار «يسمعها الطالب أيضًا» يشغّل الشيء نفسه على جهاز الطالب.',
        ur: 'طالب علم کی اسکرین پر جو کچھ ہے اسے محفوظ ہونے سے پہلے سننے کے لیے کال ونڈو یا کیبن کارڈ پر "طالب علم کے ٹریک" دبائیں: آپ کی ریکارڈنگ اور طالب علم کی اپنی ریکارڈنگز۔ "طالب علم بھی سنے" سے وہی چیز طالب علم کے کمپیوٹر پر بھی چلتی ہے۔',
      },
      {
        en: 'Press "End call" to finish. If nobody answers within 45 seconds, the call stops by itself.',
        ar: 'اضغط «إنهاء المكالمة» للانتهاء. إذا لم يُجب أحد خلال 45 ثانية تتوقف المكالمة تلقائيًا.',
        ur: 'ختم کرنے کے لیے "کال ختم کریں" دبائیں۔ اگر 45 سیکنڈ میں جواب نہ ملے تو کال خود رک جاتی ہے۔',
      },
      {
        en: 'When a student calls you, a green notice appears in the bottom corner of the screen. Press "Accept" or "Decline".',
        ar: 'عندما يتصل بك طالب يظهر إشعار أخضر في زاوية الشاشة السفلية. اضغط «قبول» أو «رفض».',
        ur: 'جب کوئی طالب علم آپ کو کال کرے تو اسکرین کے نیچے کونے میں سبز رنگ کی اطلاع آتی ہے۔ "قبول کریں" یا "مسترد کریں" دبائیں۔',
      },
    ],
  },
  {
    id: 'broadcast',
    icon: RadioTower,
    title: { en: 'Broadcasting to the class', ar: 'البث إلى الفصل', ur: 'کلاس کو براڈکاسٹ' },
    summary: {
      en: 'Show your screen and speak to every cabin at once, like a live lecture.',
      ar: 'اعرض شاشتك وتحدّث إلى جميع الكبائن معًا، كمحاضرة مباشرة.',
      ur: 'لائیو لیکچر کی طرح اپنی اسکرین دکھائیں اور ایک ساتھ تمام کیبنز سے بات کریں۔',
    },
    steps: [
      {
        en: 'Press "Broadcast to class" in the top bar.',
        ar: 'اضغط «بث للفصل» في الشريط العلوي.',
        ur: 'اوپر والی پٹی میں "کلاس کو براڈکاسٹ" دبائیں۔',
      },
      {
        en: 'Choose "All cabins", or "Choose cabins" and tick only the cabins that should receive it.',
        ar: 'اختر «كل الكبائن» أو «اختيار الكبائن» وحدّد الكبائن التي يجب أن تستقبل البث فقط.',
        ur: '"تمام کیبن" منتخب کریں، یا "کیبن منتخب کریں" پر جا کر صرف وہ کیبن چنیں جنہیں براڈکاسٹ ملنا چاہیے۔',
      },
      {
        en: 'Optionally press "Share screen" to present a window or your whole screen. Your voice and camera are included.',
        ar: 'يمكنك الضغط على «مشاركة الشاشة» لعرض نافذة أو الشاشة كاملة. يُضاف صوتك وكاميرتك تلقائيًا.',
        ur: 'چاہیں تو "اسکرین شیئر کریں" دبا کر کوئی ونڈو یا پوری اسکرین دکھائیں۔ آپ کی آواز اور کیمرہ ساتھ شامل رہتے ہیں۔',
      },
      {
        en: 'Press "Start broadcast". It opens on the students\' screens automatically. Press "Stop broadcast" when you finish.',
        ar: 'اضغط «بدء البث» فيظهر على شاشات الطلاب تلقائيًا، واضغط «إنهاء البث» عند الانتهاء.',
        ur: '"براڈکاسٹ شروع کریں" دبائیں۔ یہ طلبہ کی اسکرین پر خود کھل جاتا ہے۔ ختم ہونے پر "براڈکاسٹ ختم کریں" دبائیں۔',
      },
      {
        en: 'Press "Show a file" to teach from a file: choose it from the library or from this computer. A document opens on the students\' screens and follows you; films and sound play in the broadcast. Your voice and camera go on. For PowerPoint, Excel or pictures, open them on your computer and use "Share screen".',
        ar: 'اضغط «عرض ملف» للشرح من ملف: اختره من المكتبة أو من هذا الحاسوب. يُفتح المستند على شاشات الطلاب ويتبعك، وتعمل الأفلام والأصوات داخل البث، ويستمر صوتك وكاميرتك. أما PowerPoint وExcel والصور فافتحها على حاسوبك واستخدم «مشاركة الشاشة».',
        ur: 'فائل سے پڑھانے کے لیے "فائل دکھائیں" دبائیں اور لائبریری یا اسی کمپیوٹر سے فائل چنیں۔ دستاویز طلبہ کی اسکرین پر کھلتی ہے اور آپ کے ساتھ چلتی ہے، فلم اور آواز براڈکاسٹ میں چلتی ہیں۔ آپ کی آواز اور کیمرہ جاری رہتے ہیں۔ PowerPoint، Excel یا تصویروں کے لیے انہیں اپنے کمپیوٹر پر کھولیں اور "اسکرین شیئر کریں" استعمال کریں۔',
      },
      {
        en: 'Students can raise a hand or call you during the broadcast. Raised hands appear at the bottom of your screen: click one to talk to that student, or the tick to lower the hand. The broadcast goes on meanwhile.',
        ar: 'يستطيع الطلاب رفع اليد أو الاتصال بك أثناء البث. تظهر الأيدي المرفوعة أسفل شاشتك: اضغط على إحداها للتحدث مع الطالب، أو على علامة الصح لإنزال اليد. ويستمر البث خلال ذلك.',
        ur: 'براڈکاسٹ کے دوران طلبہ ہاتھ اٹھا سکتے ہیں یا آپ کو کال کر سکتے ہیں۔ اٹھے ہوئے ہاتھ آپ کی اسکرین کے نیچے نظر آتے ہیں: طالب علم سے بات کے لیے اس پر کلک کریں، یا ٹِک سے ہاتھ نیچے کر دیں۔ اس دوران براڈکاسٹ جاری رہتا ہے۔',
      },
      {
        en: 'To keep the lecture, press "Record lecture". Your screen, camera and voice are recorded. Press "Stop recording", or stop the broadcast, and the lecture is saved under Recordings. A lecture longer than about 70 minutes is saved in parts.',
        ar: 'للاحتفاظ بالمحاضرة اضغط «تسجيل المحاضرة»، فتُسجَّل شاشتك وكاميرتك وصوتك. اضغط «إيقاف التسجيل» أو أنهِ البث فتُحفظ المحاضرة في «التسجيلات». المحاضرة الأطول من نحو 70 دقيقة تُحفظ في أجزاء.',
        ur: 'لیکچر محفوظ رکھنے کے لیے "لیکچر ریکارڈ کریں" دبائیں۔ آپ کی اسکرین، کیمرہ اور آواز ریکارڈ ہوتی ہے۔ "ریکارڈنگ روکیں" دبائیں یا براڈکاسٹ ختم کریں، لیکچر ریکارڈنگز میں محفوظ ہو جاتا ہے۔ تقریباً 70 منٹ سے لمبا لیکچر حصوں میں محفوظ ہوتا ہے۔',
      },
    ],
  },
  {
    id: 'media',
    icon: Library,
    title: { en: 'Sharing audio, video and documents', ar: 'مشاركة الصوت والفيديو والمستندات', ur: 'آڈیو، ویڈیو اور دستاویزات شیئر کرنا' },
    summary: {
      en: 'The Media Library keeps your lesson files and sends them to cabins.',
      ar: 'تحفظ مكتبة الوسائط ملفات دروسك وترسلها إلى الكبائن.',
      ur: 'میڈیا لائبریری آپ کی سبق کی فائلیں محفوظ رکھتی ہے اور انہیں کیبنز تک بھیجتی ہے۔',
    },
    steps: [
      {
        en: 'Open "Media Library". Drag files into the upload area (audio, video, PDF, Word, PowerPoint, Excel or text), or use the "Record" tab to record your own voice.',
        ar: 'افتح «مكتبة الوسائط». اسحب الملفات إلى منطقة الرفع (صوت، فيديو، PDF، Word، PowerPoint، Excel أو نص)، أو استخدم تبويب «تسجيل» لتسجيل صوتك.',
        ur: '"میڈیا لائبریری" کھولیں۔ فائلیں اپلوڈ والی جگہ میں گھسیٹ کر ڈالیں (آڈیو، ویڈیو، PDF، Word، PowerPoint، Excel یا ٹیکسٹ)، یا "ریکارڈ" ٹیب سے اپنی آواز ریکارڈ کریں۔',
      },
      {
        en: 'Tick the files you want to send, then open the "Share" tab and choose the cabins.',
        ar: 'حدّد الملفات التي تريد إرسالها، ثم افتح تبويب «مشاركة» واختر الكبائن.',
        ur: 'جو فائلیں بھیجنی ہیں ان پر نشان لگائیں، پھر "شیئر" ٹیب کھول کر کیبن منتخب کریں۔',
      },
      {
        en: 'Pick the playback control: "Teacher-led" (you play and pause for everyone together) or "Self-paced" (each student plays it on their own). Then press "Share now".',
        ar: 'اختر طريقة التشغيل: «بقيادة الأستاذ» (تشغّل وتوقف للجميع معًا) أو «تحكم ذاتي» (يشغّل كل طالب بنفسه). ثم اضغط «مشاركة الآن».',
        ur: 'پلے بیک کنٹرول چنیں: "پروفیسر کنٹرول" (آپ سب کے لیے ایک ساتھ چلائیں اور روکیں) یا "اپنی رفتار" (ہر طالب علم خود چلائے)۔ پھر "ابھی شیئر کریں" دبائیں۔',
      },
      {
        en: 'The "Shared now" tab lists everything students can see. Press "Revoke" to take a file back.',
        ar: 'يعرض تبويب «المشارَك الآن» كل ما يراه الطلاب. اضغط «إلغاء المشاركة» لسحب ملف.',
        ur: '"ابھی شیئر شدہ" ٹیب میں وہ سب کچھ ہے جو طلبہ دیکھ سکتے ہیں۔ کوئی فائل واپس لینے کے لیے "واپس لیں" دبائیں۔',
      },
      {
        en: 'Next to a PDF, Word (.docx) or text file in "Shared now", press "Open on student screens". You scroll and zoom, and the students see the same place. Save older Word files, PowerPoint and Excel as PDF first.',
        ar: 'بجانب ملف PDF أو Word ‏(.docx) أو نص في «المشارَك الآن» اضغط «فتح على شاشات الطلاب». أنت تمرّر وتكبّر، ويرى الطلاب الموضع نفسه. احفظ ملفات Word القديمة وPowerPoint وExcel بصيغة PDF أولًا.',
        ur: '"ابھی شیئر شدہ" میں PDF، Word (.docx) یا ٹیکسٹ فائل کے ساتھ "طلبہ کی اسکرین پر کھولیں" دبائیں۔ آپ اسکرول اور زوم کریں گے اور طلبہ کو وہی جگہ نظر آئے گی۔ پرانی Word، PowerPoint اور Excel فائلیں پہلے PDF میں محفوظ کریں۔',
      },
      {
        en: 'With the tools above the open document you can highlight, draw, write notes, point, and enlarge a part. The students see everything at once. Your marks are kept for the next time you open the file; the bin removes them.',
        ar: 'بالأدوات فوق المستند المفتوح يمكنك التظليل والرسم وكتابة الملاحظات والإشارة وتكبير جزء. يرى الطلاب كل شيء فورًا. تُحفظ علاماتك للمرة القادمة التي تفتح فيها الملف، وتزيلها سلة المهملات.',
        ur: 'کھلی دستاویز کے اوپر والے ٹولز سے آپ ہائی لائٹ کر سکتے ہیں، ڈرائنگ کر سکتے ہیں، نوٹ لکھ سکتے ہیں، اشارہ کر سکتے ہیں اور کسی حصے کو بڑا کر سکتے ہیں۔ طلبہ کو سب کچھ فوراً نظر آتا ہے۔ آپ کے نشان اگلی بار کے لیے محفوظ رہتے ہیں؛ ڈبے کے بٹن سے ہٹ جاتے ہیں۔',
      },
      {
        en: 'Select words to change their colour or size, or to make them bold or underlined. With nothing selected, the size buttons change the whole document. The size and bold buttons work in Word and text files, not in PDF.',
        ar: 'حدّد كلمات لتغيير لونها أو حجمها أو لجعلها غامقة أو تحتها خط. إذا لم تحدد شيئًا تغيّر أزرار الحجم المستند كله. يعمل الحجم والخط الغامق في ملفات Word والنصوص، لا في PDF.',
        ur: 'الفاظ منتخب کر کے ان کا رنگ یا سائز بدلیں، انہیں موٹا کریں یا نیچے لکیر لگائیں۔ کچھ منتخب نہ ہو تو سائز کے بٹن پوری دستاویز پر اثر کرتے ہیں۔ سائز اور موٹا کرنے کے بٹن Word اور ٹیکسٹ فائلوں میں کام کرتے ہیں، PDF میں نہیں۔',
      },
    ],
    tip: {
      en: 'To send something to one student quickly, press "Send file" on their cabin card — that cabin is already selected.',
      ar: 'لإرسال ملف إلى طالب واحد بسرعة، اضغط «إرسال ملف» على بطاقة كابينته — تكون الكابينة محددة مسبقًا.',
      ur: 'کسی ایک طالب علم کو جلدی فائل بھیجنی ہو تو اس کے کیبن کارڈ پر "فائل بھیجیں" دبائیں — وہ کیبن پہلے سے منتخب ہوگا۔',
    },
  },
  {
    id: 'submissions',
    icon: Inbox,
    title: { en: 'Checking and grading student work', ar: 'مراجعة أعمال الطلاب وتقييمها', ur: 'طلبہ کے کام کی جانچ اور نمبر دینا' },
    summary: {
      en: 'Student voice recordings and practice sessions arrive in Submissions.',
      ar: 'تصل تسجيلات الطلاب الصوتية وجلسات التدريب إلى «التسليمات».',
      ur: 'طلبہ کی وائس ریکارڈنگز اور پریکٹس سیشن "جمع شدہ" میں آتے ہیں۔',
    },
    steps: [
      {
        en: 'The number on the "Submissions" button shows new work. A small notice also appears when a student saves a recording.',
        ar: 'يُظهر الرقم على زر «التسليمات» الأعمال الجديدة، ويظهر إشعار صغير عندما يحفظ طالب تسجيلًا.',
        ur: '"جمع شدہ" بٹن پر لکھا نمبر نیا کام بتاتا ہے۔ جب کوئی طالب علم ریکارڈنگ محفوظ کرتا ہے تو ایک چھوٹی اطلاع بھی آتی ہے۔',
      },
      {
        en: 'Switch between "Voice recordings" and "Practice sessions", then select a student from the list and listen.',
        ar: 'بدّل بين «التسجيلات الصوتية» و«جلسات التدريب»، ثم اختر طالبًا من القائمة واستمع.',
        ur: '"وائس ریکارڈنگز" اور "پریکٹس سیشنز" میں سے چنیں، پھر فہرست سے طالب علم منتخب کر کے سنیں۔',
      },
      {
        en: 'Enter the marks and a remark, then press "Save". The student sees the grade in My Recordings.',
        ar: 'أدخل الدرجة وملاحظة ثم اضغط «حفظ». يرى الطالب التقييم في «تسجيلاتي».',
        ur: 'نمبر اور تبصرہ لکھ کر "محفوظ کریں" دبائیں۔ طالب علم "میری ریکارڈنگز" میں اپنے نمبر دیکھتا ہے۔',
      },
      {
        en: 'If a student records a new track after your review, the practice session comes back under "Pending" with the label "New take". Listen to it and press "Save review" again, even if the marks stay the same.',
        ar: 'إذا سجّل الطالب مسارًا جديدًا بعد مراجعتك، تعود جلسة التدريب إلى «قيد الانتظار» مع علامة «محاولة جديدة». استمع إليها واضغط «حفظ المراجعة» مرة أخرى، حتى لو بقيت الدرجة كما هي.',
        ur: 'اگر طالب علم آپ کے جائزے کے بعد نیا ٹریک ریکارڈ کرے تو پریکٹس سیشن "نیا ٹیک" کے نشان کے ساتھ دوبارہ "باقی" میں آ جاتا ہے۔ اسے سن کر "جائزہ محفوظ کریں" دوبارہ دبائیں، چاہے نمبر وہی رہیں۔',
      },
      {
        en: 'Press "Lock" to stop the student from deleting a recording, for example before an exam. Graded recordings and reviewed practice sessions are locked automatically.',
        ar: 'اضغط «قفل» لمنع الطالب من حذف التسجيل، مثلًا قبل الامتحان. أما التسجيلات المُقيَّمة وجلسات التدريب التي تمت مراجعتها فتُقفل تلقائيًا.',
        ur: 'طالب علم کو ریکارڈنگ حذف کرنے سے روکنا ہو، مثلاً امتحان سے پہلے، تو "لاک" دبائیں۔ نمبر ملنے کے بعد ریکارڈنگ اور جائزے کے بعد پریکٹس سیشن خود لاک ہو جاتے ہیں۔',
      },
      {
        en: 'Press "Delete" to remove a recording or a practice session permanently, for the student too. You can still do this after grading or reviewing it. Inside a practice session every track has its own "Delete", also the ones you recorded.',
        ar: 'اضغط «حذف» لإزالة تسجيل أو جلسة تدريب نهائيًا، لدى الطالب أيضًا. يمكنك ذلك حتى بعد التقييم أو المراجعة. وداخل جلسة التدريب لكل مسار زر «حذف» خاص به، حتى المسارات التي سجّلتها أنت.',
        ur: 'ریکارڈنگ یا پریکٹس سیشن ہمیشہ کے لیے ہٹانے کے لیے "حذف کریں" دبائیں، وہ طالب علم کے پاس سے بھی ہٹ جائے گا۔ یہ نمبر دینے یا جائزہ لینے کے بعد بھی ہو سکتا ہے۔ پریکٹس سیشن کے اندر ہر ٹریک کا اپنا "حذف کریں" بٹن ہے، آپ کے ریکارڈ کیے ہوئے ٹریک کا بھی۔',
      },
    ],
    tip: {
      en: 'Keyboard: ↑ / ↓ moves between students, Space plays or pauses, Esc closes.',
      ar: 'لوحة المفاتيح: ↑ / ↓ للتنقل بين الطلاب، المسافة للتشغيل أو الإيقاف، Esc للإغلاق.',
      ur: 'کی بورڈ: ↑ / ↓ سے طلبہ کے درمیان جائیں، اسپیس سے چلائیں یا روکیں، Esc سے بند کریں۔',
    },
  },
  {
    id: 'recordings',
    icon: Clapperboard,
    title: { en: 'Saved class recordings', ar: 'تسجيلات الفصل المحفوظة', ur: 'محفوظ کلاس ریکارڈنگز' },
    summary: {
      en: 'Lectures, calls and live views you recorded are kept here. Students cannot open them; other professors can.',
      ar: 'تُحفظ هنا المحاضرات والمكالمات والعروض المباشرة التي سجّلتها. لا يستطيع الطلاب فتحها، ويستطيع الأساتذة الآخرون ذلك.',
      ur: 'ریکارڈ کیے گئے لیکچر، کالیں اور لائیو ویو یہاں محفوظ رہتے ہیں۔ طلبہ انہیں نہیں کھول سکتے، دوسرے پروفیسر کھول سکتے ہیں۔',
    },
    steps: [
      {
        en: 'Open "Recordings" and select a recording from the list to watch it.',
        ar: 'افتح «التسجيلات» واختر تسجيلًا من القائمة لمشاهدته.',
        ur: '"ریکارڈنگز" کھولیں اور دیکھنے کے لیے فہرست سے کوئی ریکارڈنگ منتخب کریں۔',
      },
      {
        en: 'Press "Download" to keep a copy on this computer, or "Delete" to remove it permanently.',
        ar: 'اضغط «تنزيل» للاحتفاظ بنسخة على هذا الحاسوب، أو «حذف» لإزالته نهائيًا.',
        ur: 'اس کمپیوٹر پر کاپی رکھنے کے لیے "ڈاؤن لوڈ"، یا ہمیشہ کے لیے ہٹانے کے لیے "حذف کریں" دبائیں۔',
      },
    ],
  },
  {
    id: 'users',
    icon: Users,
    title: { en: 'Accounts and lab setup', ar: 'الحسابات وإعداد المختبر', ur: 'اکاؤنٹس اور لیب سیٹ اپ' },
    summary: {
      en: 'Manage cabin logins, student PINs and new lab computers from "Users".',
      ar: 'أدِر حسابات الكبائن ورموز الطلاب وأجهزة المختبر الجديدة من «المستخدمون».',
      ur: '"صارفین" سے کیبن لاگ ان، طلبہ کے PIN اور لیب کے نئے کمپیوٹرز کا انتظام کریں۔',
    },
    steps: [
      {
        en: '"Cabin accounts": reset a cabin\'s password, or disable an account so nobody can sign in with it.',
        ar: '«حسابات الكبائن»: أعد تعيين كلمة مرور الكابينة، أو عطّل الحساب حتى لا يدخل به أحد.',
        ur: '"کیبن اکاؤنٹس": کسی کیبن کا پاس ورڈ ری سیٹ کریں، یا اکاؤنٹ بند کریں تاکہ اس سے کوئی لاگ ان نہ کر سکے۔',
      },
      {
        en: '"New password for all cabins" gives every cabin account the same new password at once. All cabin PCs are then signed out and need the new password, so do it outside class time.',
        ar: '«كلمة مرور جديدة لجميع الكبائن» تعطي جميع حسابات الكبائن كلمة المرور الجديدة نفسها دفعة واحدة. بعدها يتم تسجيل خروج جميع أجهزة الكبائن وتحتاج إلى الكلمة الجديدة، فافعل ذلك خارج وقت الدرس.',
        ur: '"سب کیبنز کا نیا پاس ورڈ" ایک ساتھ ہر کیبن اکاؤنٹ کو ایک ہی نیا پاس ورڈ دیتا ہے۔ اس کے بعد سب کیبن پی سیز سائن آؤٹ ہو جاتے ہیں اور نیا پاس ورڈ مانگتے ہیں، اس لیے یہ کلاس کے وقت کے علاوہ کریں۔',
      },
      {
        en: '"Change my password" changes your own password. You are then signed out on every device and sign in again with the new one.',
        ar: '«تغيير كلمة مروري» يغيّر كلمة مرور حسابك أنت. بعدها يتم تسجيل خروجك من جميع الأجهزة وتدخل بكلمة المرور الجديدة.',
        ur: '"میرا پاس ورڈ تبدیل کریں" سے اپنا پاس ورڈ بدلیں۔ اس کے بعد آپ ہر ڈیوائس سے سائن آؤٹ ہو جائیں گے اور نئے پاس ورڈ سے لاگ ان کریں گے۔',
      },
      {
        en: '"Students (Roll No + PIN)": if a student forgets their PIN, set a new one here.',
        ar: '«الطلاب (الرقم الجامعي + الرمز)»: إذا نسي طالب رمزه فعيّن له رمزًا جديدًا هنا.',
        ur: '"طلبہ (رول نمبر + PIN)": اگر کوئی طالب علم اپنا PIN بھول جائے تو یہاں نیا PIN لگائیں۔',
      },
      {
        en: 'In "Cabin accounts", the "Classmate calls" and "Sign out" switches control each cabin: classmate calls and the student\'s Sign out button are off until you turn them on. Use the buttons above the table to change all cabins at once.',
        ar: 'في «حسابات الكبائن» يتحكم مفتاحا «مكالمات الزملاء» و«تسجيل الخروج» في كل كابينة: تبقى مكالمات الزملاء وزر تسجيل الخروج للطالب معطَّلين حتى تفعّلهما. استخدم الأزرار فوق الجدول لتغيير جميع الكبائن دفعة واحدة.',
        ur: '"کیبن اکاؤنٹس" میں "ہم جماعت کالز" اور "سائن آؤٹ" کے سوئچ ہر کیبن کو کنٹرول کرتے ہیں: جب تک آپ آن نہ کریں، ہم جماعت کالز اور طالب علم کا سائن آؤٹ بٹن بند رہتے ہیں۔ تمام کیبنز کو ایک ساتھ بدلنے کے لیے جدول کے اوپر والے بٹن استعمال کریں۔',
      },
      {
        en: '"Monitoring history" lists every screen view, listen and webcam view with the date and time.',
        ar: '«سجل المراقبة» يعرض كل مشاهدة للشاشة واستماع ومشاهدة للكاميرا مع التاريخ والوقت.',
        ur: '"نگرانی کی تاریخ" میں ہر اسکرین دیکھنے، سننے اور ویب کیم دیکھنے کا ریکارڈ تاریخ اور وقت کے ساتھ ہوتا ہے۔',
      },
      {
        en: '"Install on cabin PCs" gives the Windows installer and the setup script for new student computers.',
        ar: '«التثبيت على أجهزة الكبائن» يوفّر برنامج تثبيت ويندوز وملف الإعداد لأجهزة الطلاب الجديدة.',
        ur: '"کیبن کمپیوٹرز پر انسٹال" میں طلبہ کے نئے کمپیوٹرز کے لیے ونڈوز انسٹالر اور سیٹ اپ فائل ملتی ہے۔',
      },
    ],
  },
  {
    id: 'license',
    icon: BadgeCheck,
    title: { en: 'Licence and cabins', ar: 'الترخيص والكبائن', ur: 'لائسنس اور کیبن' },
    summary: {
      en: 'Your licence key decides how many cabins are active.',
      ar: 'مفتاح الترخيص يحدد عدد الكبائن المفعّلة.',
      ur: 'آپ کی لائسنس کی طے کرتی ہے کہ کتنے کیبن فعال ہوں۔',
    },
    steps: [
      {
        en: 'A licence says how many cabins your lab can use. It is valid for a lifetime. The app owner issues the licence key.',
        ar: 'يحدد الترخيص عدد الكبائن التي يمكن لمختبرك استخدامها، وصلاحيته مدى الحياة. مالك التطبيق هو من يصدر مفتاح الترخيص.',
        ur: 'لائسنس بتاتا ہے کہ آپ کی لیب کتنے کیبن استعمال کر سکتی ہے۔ یہ تاحیات ہوتا ہے۔ لائسنس کی ایپ کا مالک جاری کرتا ہے۔',
      },
      {
        en: 'Open "Licence", type or paste the key, press "Check key" to see what it gives, then press "Activate".',
        ar: 'افتح «الترخيص»، واكتب المفتاح أو الصقه، واضغط «تحقق من المفتاح» لترى ما يمنحه، ثم اضغط «تفعيل».',
        ur: '"لائسنس" کھولیں، کی لکھیں یا پیسٹ کریں، "کی چیک کریں" سے دیکھیں کہ اس سے کیا ملے گا، پھر "فعال کریں" دبائیں۔',
      },
      {
        en: 'Keys add up: a key for 10 cabins and then a key for 20 cabins give you 30. Cabins are active from cabin 1 upwards.',
        ar: 'المفاتيح تتجمع: مفتاح لعشر كبائن ثم مفتاح لعشرين يمنحانك 30. تُفعَّل الكبائن ابتداءً من الكابينة 1.',
        ur: 'کیز جمع ہوتی ہیں: 10 کیبن کی ایک کی اور پھر 20 کی دوسری کی سے 30 کیبن ملتے ہیں۔ کیبن 1 سے آگے ترتیب سے فعال ہوتے ہیں۔',
      },
      {
        en: 'Each cabin PC signs in with its cabin name (shown under "Licence") and the cabin password you chose.',
        ar: 'يسجّل كل جهاز كابينة الدخول باسم الكابينة (الظاهر في «الترخيص») وكلمة مرور الكبائن التي اخترتها.',
        ur: 'ہر کیبن پی سی اپنے کیبن کے نام ("لائسنس" میں لکھا ہوا) اور آپ کے رکھے ہوئے کیبن پاس ورڈ سے لاگ ان کرتا ہے۔',
      },
      {
        en: '"Print licence" prints a one-page certificate with your licence details.',
        ar: '«طباعة الترخيص» تطبع شهادة من صفحة واحدة بتفاصيل ترخيصك.',
        ur: '"لائسنس پرنٹ کریں" سے آپ کے لائسنس کی تفصیل کا ایک صفحے کا سرٹیفکیٹ پرنٹ ہوتا ہے۔',
      },
    ],
    tip: {
      en: 'Inactive cabins that are already signed in become active by themselves after a key was entered.',
      ar: 'الكبائن غير المفعّلة المسجَّلة الدخول تُفعَّل تلقائيًا بعد إدخال المفتاح.',
      ur: 'جو غیر فعال کیبن پہلے سے لاگ ان ہیں وہ کی درج ہوتے ہی خود فعال ہو جاتے ہیں۔',
    },
  },
];

export const studentHelp: HelpSection[] = [
  {
    id: 'start',
    icon: LogIn,
    title: { en: 'Getting started', ar: 'البداية', ur: 'شروعات' },
    summary: {
      en: 'Sign in at your cabin and make sure your headset works.',
      ar: 'سجّل الدخول في كابينتك وتأكد من أن سماعتك تعمل.',
      ur: 'اپنے کیبن پر لاگ ان کریں اور دیکھ لیں کہ ہیڈسیٹ ٹھیک کام کر رہا ہے۔',
    },
    steps: [
      {
        en: 'Enter the cabin username (for example cabin01) and the password given by the lab.',
        ar: 'أدخل اسم مستخدم الكابينة (مثل cabin01) وكلمة المرور التي يعطيها المختبر.',
        ur: 'کیبن کا یوزر نیم (مثلاً cabin01) اور لیب کا دیا ہوا پاس ورڈ درج کریں۔',
      },
      {
        en: 'Tick the box to confirm you understand that the professor can see your screen and hear your audio during class, then press "Sign in".',
        ar: 'ضع علامة في المربع لتأكيد علمك بأن الأستاذ يرى شاشتك ويسمع صوتك أثناء الدرس، ثم اضغط «تسجيل الدخول».',
        ur: 'خانے پر نشان لگا کر تصدیق کریں کہ آپ جانتے ہیں کہ کلاس کے دوران پروفیسر آپ کی اسکرین دیکھ اور آواز سن سکتے ہیں، پھر "لاگ ان کریں" دبائیں۔',
      },
      {
        en: 'Check the "Microphone and webcam" line. It should say "Working" and the small bars move when you speak. If not, allow the microphone and camera when the browser asks, then press "Try again".',
        ar: 'تحقق من سطر «الميكروفون وكاميرا الويب»؛ يجب أن يظهر «يعمل» وأن تتحرك الأشرطة الصغيرة عندما تتكلم. إن لم يظهر فاسمح بالميكروفون والكاميرا عندما يطلب المتصفح، ثم اضغط «حاول مرة أخرى».',
        ur: '"مائیکروفون اور ویب کیم" والی لائن دیکھیں۔ وہاں "کام کر رہا ہے" لکھا ہونا چاہیے اور بولنے پر چھوٹی پٹیاں ہلنی چاہئیں۔ اگر نہیں، تو براؤزر پوچھے تو مائیکروفون اور کیمرہ کی اجازت دیں، پھر "دوبارہ کوشش کریں" دبائیں۔',
      },
      {
        en: 'If the computer has two microphones (headset and webcam), press "Microphone" in the top bar, choose your headset and speak to test it.',
        ar: 'إذا كان في الحاسوب ميكروفونان (السماعة وكاميرا الويب)، فاضغط «الميكروفون» في الشريط العلوي واختر سماعتك وتكلّم لاختبارها.',
        ur: 'اگر کمپیوٹر میں دو مائیکروفون ہوں (ہیڈسیٹ اور ویب کیم)، تو اوپر کی پٹی میں "مائیکروفون" دبائیں، اپنا ہیڈسیٹ منتخب کریں اور بول کر جانچیں۔',
      },
      {
        en: 'You can change the language at any time from the top bar.',
        ar: 'يمكنك تغيير اللغة في أي وقت من الشريط العلوي.',
        ur: 'آپ اوپر کی پٹی سے کسی بھی وقت زبان بدل سکتے ہیں۔',
      },
    ],
  },
  {
    id: 'help',
    icon: Hand,
    title: { en: 'Asking the professor for help', ar: 'طلب المساعدة من الأستاذ', ur: 'پروفیسر سے مدد مانگنا' },
    summary: {
      en: 'Raise your hand or call the professor directly.',
      ar: 'ارفع يدك أو اتصل بالأستاذ مباشرة.',
      ur: 'ہاتھ اٹھائیں یا پروفیسر کو براہِ راست کال کریں۔',
    },
    steps: [
      {
        en: 'Press "Raise hand". The professor gets an alert with your cabin number. When the professor answers, your hand goes down by itself. Press the button again to lower it yourself.',
        ar: 'اضغط «رفع اليد» فيصل للأستاذ تنبيه برقم كابينتك. وعندما يجيبك الأستاذ تنزل يدك تلقائيًا. اضغط الزر مرة أخرى لإنزالها بنفسك.',
        ur: '"ہاتھ اٹھائیں" دبائیں۔ پروفیسر کو آپ کے کیبن نمبر کے ساتھ اطلاع ملتی ہے۔ پروفیسر جواب دیں تو ہاتھ خود نیچے ہو جاتا ہے۔ خود نیچے کرنے کے لیے بٹن دوبارہ دبائیں۔',
      },
      {
        en: 'Press "Call professor" for a video call, or the phone button next to it for a voice-only call.',
        ar: 'اضغط «مكالمة الأستاذ» لمكالمة فيديو، أو زر الهاتف بجانبه لمكالمة صوتية فقط.',
        ur: 'ویڈیو کال کے لیے "پروفیسر کو کال کریں" دبائیں، یا صرف آواز والی کال کے لیے اس کے ساتھ والا فون بٹن دبائیں۔',
      },
      {
        en: 'When the professor calls you, the call connects by itself and a small window appears in the bottom corner of your screen — even if the lab app is minimised. In a video call it shows the professor\'s camera. If the professor shares a screen, the call opens large by itself. You can keep working; drag the window if it covers something, and use its button to open the call in the app.',
        ar: 'عندما يتصل بك الأستاذ تتصل المكالمة تلقائيًا وتظهر نافذة صغيرة في زاوية الشاشة السفلية — حتى لو كان تطبيق المختبر مصغّرًا. في مكالمة الفيديو تعرض كاميرا الأستاذ. وإذا شارك الأستاذ شاشته تُفتح المكالمة كبيرة تلقائيًا. يمكنك مواصلة عملك، واسحب النافذة إذا غطّت شيئًا، واستخدم زرها لفتح المكالمة في التطبيق.',
        ur: 'جب پروفیسر آپ کو کال کریں تو کال خود جڑ جاتی ہے اور اسکرین کے نیچے کونے میں ایک چھوٹی ونڈو آ جاتی ہے — چاہے لیب ایپ چھوٹی (minimise) کی ہوئی ہو۔ ویڈیو کال میں اس میں پروفیسر کا کیمرہ دکھتا ہے۔ اگر پروفیسر اسکرین شیئر کریں تو کال خود بڑی ہو جاتی ہے۔ آپ اپنا کام جاری رکھ سکتے ہیں؛ ونڈو کسی چیز کو ڈھک لے تو اسے پکڑ کر ہٹا دیں، اور اس کے بٹن سے کال کو ایپ میں کھولیں۔',
      },
    ],
  },
  {
    id: 'recorder',
    icon: Mic,
    title: { en: 'Recording your voice', ar: 'تسجيل صوتك', ur: 'اپنی آواز ریکارڈ کرنا' },
    summary: {
      en: 'Practise pronunciation with the Voice Recorder. Saved recordings reach your professor.',
      ar: 'تدرّب على النطق باستخدام المسجّل الصوتي. تصل التسجيلات المحفوظة إلى أستاذك.',
      ur: 'وائس ریکارڈر سے تلفظ کی مشق کریں۔ محفوظ کی گئی ریکارڈنگ آپ کے پروفیسر تک پہنچ جاتی ہے۔',
    },
    steps: [
      {
        en: 'Press "Start recording" and speak. Press "Stop" when you finish (up to 10 minutes).',
        ar: 'اضغط «بدء التسجيل» وتحدّث، ثم اضغط «إيقاف» عند الانتهاء (حتى 10 دقائق).',
        ur: '"ریکارڈنگ شروع کریں" دبا کر بولیں۔ ختم ہونے پر "روکیں" دبائیں (زیادہ سے زیادہ 10 منٹ)۔',
      },
      {
        en: 'While you speak you see your sound wave. The line on it is your pitch: it goes up when your voice goes up.',
        ar: 'أثناء حديثك ترى موجة صوتك. الخط الذي فوقها هو نبرتك: يرتفع عندما يرتفع صوتك.',
        ur: 'بولتے وقت آپ کو اپنی آواز کی لہر نظر آتی ہے۔ اس پر بنی لکیر آپ کی پچ ہے: آواز اونچی ہو تو لکیر اوپر جاتی ہے۔',
      },
      {
        en: 'Listen to your recording. Press "Record again" to try once more, or give it a title and press "Save".',
        ar: 'استمع إلى تسجيلك. اضغط «سجّل مرة أخرى» لإعادة المحاولة، أو اكتب عنوانًا واضغط «حفظ».',
        ur: 'اپنی ریکارڈنگ سنیں۔ دوبارہ کوشش کے لیے "پھر سے ریکارڈ کریں" دبائیں، یا عنوان لکھ کر "محفوظ کریں" دبائیں۔',
      },
      {
        en: 'The first time you save, you are asked for your Roll No and PIN (see the next topic).',
        ar: 'عند الحفظ أول مرة يُطلب منك رقمك الجامعي ورمزك السري (انظر الموضوع التالي).',
        ur: 'پہلی بار محفوظ کرتے وقت آپ سے رول نمبر اور PIN پوچھا جائے گا (اگلا موضوع دیکھیں)۔',
      },
      {
        en: 'When your professor records in a call, that recording stays here as an amber track. Press its play button to listen, then "Record new track" to record yourself on a green track under it. Press "Pause recording" whenever you want to listen again: the professor\'s track goes on where you paused it, and "Continue recording" goes on with your own.',
        ar: 'عندما يسجّل أستاذك أثناء المكالمة يبقى التسجيل هنا مسارًا بلون كهرماني. اضغط زر التشغيل فيه للاستماع، ثم «تسجيل مسار جديد» لتسجيل صوتك على مسار أخضر تحته. اضغط «إيقاف التسجيل مؤقتًا» كلما أردت الاستماع مجددًا: يتابع مسار الأستاذ من حيث توقف، ويتابع «متابعة التسجيل» مسارك أنت.',
        ur: 'جب پروفیسر کال میں ریکارڈ کرتے ہیں تو وہ ریکارڈنگ یہاں زرد ٹریک کے طور پر رہتی ہے۔ سننے کے لیے اس کا پلے بٹن دبائیں، پھر نیچے سبز ٹریک پر اپنی آواز کے لیے "نیا ٹریک ریکارڈ کریں" دبائیں۔ دوبارہ سننا ہو تو "ریکارڈنگ وقفہ" دبائیں: پروفیسر کا ٹریک وہیں سے چلے گا جہاں رکا تھا، اور "ریکارڈنگ جاری رکھیں" سے آپ کی اپنی ریکارڈنگ آگے بڑھے گی۔',
      },
      {
        en: 'Nothing has to be saved in between. "Save all tracks" keeps the professor\'s track and yours together in the Practice Studio, where your professor can listen to them.',
        ar: 'لا حاجة إلى الحفظ بين المحاولات. «حفظ كل المسارات» يحفظ مسار الأستاذ ومساراتك معًا في استوديو التدريب حيث يمكن للأستاذ الاستماع إليها.',
        ur: 'بیچ میں کچھ محفوظ کرنا ضروری نہیں۔ "تمام ٹریک محفوظ کریں" پروفیسر کا ٹریک اور آپ کے ٹریک ایک ساتھ پریکٹس اسٹوڈیو میں رکھتا ہے، جہاں پروفیسر انہیں سن سکتے ہیں۔',
      },
    ],
  },
  {
    id: 'my-recordings',
    icon: Lock,
    title: { en: 'My Recordings and your PIN', ar: 'تسجيلاتي ورمزك السري', ur: 'میری ریکارڈنگز اور آپ کا PIN' },
    summary: {
      en: 'Cabin computers are shared, so your recordings are protected by your Roll No and a PIN.',
      ar: 'أجهزة الكبائن مشتركة، لذلك تُحمى تسجيلاتك برقمك الجامعي ورمز سري.',
      ur: 'کیبن کمپیوٹر سب استعمال کرتے ہیں، اس لیے آپ کی ریکارڈنگز رول نمبر اور PIN سے محفوظ رہتی ہیں۔',
    },
    steps: [
      {
        en: 'First time: press "First time? Create profile", enter your Roll No and choose a 4–6 digit PIN.',
        ar: 'أول مرة: اضغط «أول مرة؟ أنشئ ملفك»، وأدخل رقمك الجامعي واختر رمزًا من 4 إلى 6 أرقام.',
        ur: 'پہلی بار: "پہلی بار؟ پروفائل بنائیں" دبائیں، اپنا رول نمبر لکھیں اور 4 سے 6 ہندسوں کا PIN چنیں۔',
      },
      {
        en: 'Next time, enter your Roll No and PIN and press "Unlock" to see your recordings.',
        ar: 'في المرات التالية أدخل رقمك الجامعي ورمزك واضغط «فتح» لرؤية تسجيلاتك.',
        ur: 'اگلی بار رول نمبر اور PIN لکھ کر "کھولیں" دبائیں تو آپ کی ریکارڈنگز نظر آئیں گی۔',
      },
      {
        en: 'Each recording shows its status: Submitted, then Graded with your marks and the professor\'s remark.',
        ar: 'يظهر لكل تسجيل حالته: «مُسلَّم» ثم «مُقيَّم» مع درجتك وملاحظة الأستاذ.',
        ur: 'ہر ریکارڈنگ پر اس کا اسٹیٹس ہوتا ہے: "جمع کرایا گیا"، پھر "نمبر دیے گئے" آپ کے نمبروں اور پروفیسر کے تبصرے کے ساتھ۔',
      },
      {
        en: 'Press "Lock" before you leave. It also locks by itself after 5 minutes without activity.',
        ar: 'اضغط «قفل» قبل أن تغادر. كما يُقفل تلقائيًا بعد 5 دقائق دون نشاط.',
        ur: 'جانے سے پہلے "لاک" دبائیں۔ 5 منٹ تک کچھ نہ کرنے پر یہ خود بھی لاک ہو جاتا ہے۔',
      },
    ],
    tip: {
      en: 'Forgot your PIN? Ask your professor — they can set a new one.',
      ar: 'نسيت رمزك؟ اطلب من أستاذك — يمكنه تعيين رمز جديد.',
      ur: 'PIN بھول گئے؟ اپنے پروفیسر سے کہیں — وہ نیا PIN لگا سکتے ہیں۔',
    },
  },
  {
    id: 'practice-studio',
    icon: AudioWaveform,
    title: { en: 'Practice Studio (multi-track)', ar: 'استوديو التدريب (متعدد المسارات)', ur: 'پریکٹس اسٹوڈیو (ملٹی ٹریک)' },
    summary: {
      en: 'Record several takes next to the professor\'s reference audio and compare them.',
      ar: 'سجّل عدة محاولات بجانب المقطع المرجعي للأستاذ وقارن بينها.',
      ur: 'پروفیسر کے ریفرنس آڈیو کے ساتھ کئی بار ریکارڈ کریں اور ان کا موازنہ کریں۔',
    },
    steps: [
      {
        en: 'Unlock with your Roll No and PIN, then press "New session". Choose a reference track from your professor, or record freely.',
        ar: 'افتح برقمك الجامعي ورمزك، ثم اضغط «جلسة جديدة». اختر مقطعًا مرجعيًا من أستاذك أو سجّل بحرية.',
        ur: 'رول نمبر اور PIN سے کھولیں، پھر "نیا سیشن" دبائیں۔ پروفیسر کا ریفرنس ٹریک چنیں یا آزادانہ ریکارڈ کریں۔',
      },
      {
        en: 'Put on headphones and press "Record new track". Repeat as many times as you like — each take becomes its own track.',
        ar: 'ضع السماعات واضغط «تسجيل مسار جديد». كرّر ما شئت — تصبح كل محاولة مسارًا مستقلًا.',
        ur: 'ہیڈ فون لگائیں اور "نیا ٹریک ریکارڈ کریں" دبائیں۔ جتنی بار چاہیں دہرائیں — ہر کوشش الگ ٹریک بن جاتی ہے۔',
      },
      {
        en: 'Not happy with a track? Press "Record again" on it: the new take replaces the old one. Do this as often as you like, or press "Delete" to remove it. A track recorded by your professor can only be deleted by your professor.',
        ar: 'لم يعجبك المسار؟ اضغط «سجّل مرة أخرى» عليه فتحل المحاولة الجديدة محل القديمة. كرّر ذلك كما تشاء، أو اضغط «حذف» لإزالته. أما المسار الذي سجّله أستاذك فلا يحذفه إلا أستاذك.',
        ur: 'ٹریک پسند نہیں آیا؟ اس پر "دوبارہ ریکارڈ کریں" دبائیں: نئی ریکارڈنگ پرانی کی جگہ لے لیتی ہے۔ جتنی بار چاہیں ایسا کریں، یا "حذف کریں" سے ہٹا دیں۔ پروفیسر کا ریکارڈ کیا ہوا ٹریک صرف پروفیسر ہی حذف کر سکتے ہیں۔',
      },
      {
        en: 'Play all tracks together. Use M (mute), S (solo) and the volume slider on each track to compare.',
        ar: 'شغّل كل المسارات معًا، واستخدم M (كتم) وS (منفرد) ومنزلق الصوت في كل مسار للمقارنة.',
        ur: 'تمام ٹریک ایک ساتھ چلائیں۔ موازنے کے لیے ہر ٹریک پر M (میوٹ)، S (سولو) اور آواز کا سلائیڈر استعمال کریں۔',
      },
      {
        en: 'Under the tracks, "Compare with the professor" draws your pitch line over the professor\'s. Listen to both one after the other and try again until the lines are close. The percentage is only a practice aid, not a mark.',
        ar: 'تحت المسارات يرسم قسم «المقارنة مع الأستاذ» خط نبرتك فوق خط الأستاذ. استمع إليهما واحدًا بعد الآخر وأعد المحاولة حتى يتقارب الخطان. النسبة للمساعدة في التدريب فقط وليست درجة.',
        ur: 'ٹریکس کے نیچے "پروفیسر سے موازنہ" میں آپ کی پچ کی لکیر پروفیسر کی لکیر کے اوپر بنتی ہے۔ دونوں کو باری باری سنیں اور لکیریں قریب آنے تک دوبارہ کوشش کریں۔ فیصد صرف مشق کے لیے ہے، نمبر نہیں۔',
      },
      {
        en: 'Your professor can listen to the session right away. After the professor has reviewed it, the session and the reviewed tracks can no longer be changed or deleted, but you can still record new tracks.',
        ar: 'يستطيع الأستاذ الاستماع إلى الجلسة فورًا. وبعد أن يراجعها لا يمكن تعديل الجلسة أو المسارات التي تمت مراجعتها أو حذفها، لكن يمكنك تسجيل مسارات جديدة.',
        ur: 'پروفیسر سیشن فوراً سن سکتے ہیں۔ جب وہ جائزہ لے لیں تو سیشن اور جائزہ شدہ ٹریکس تبدیل یا حذف نہیں ہو سکتے، لیکن آپ نئے ٹریکس ریکارڈ کر سکتے ہیں۔',
      },
    ],
  },
  {
    id: 'materials',
    icon: BookOpen,
    title: { en: 'Lab materials and documents', ar: 'مواد المختبر والمستندات', ur: 'لیب مواد اور دستاویزات' },
    summary: {
      en: 'Audio, video and documents shared by your professor appear on your screen.',
      ar: 'تظهر على شاشتك الملفات الصوتية والفيديو والمستندات التي يشاركها أستاذك.',
      ur: 'پروفیسر کی شیئر کی ہوئی آڈیو، ویڈیو اور دستاویزات آپ کی اسکرین پر آ جاتی ہیں۔',
    },
    steps: [
      {
        en: 'Audio and video appear under "Lab Materials". Choose a file from the list and press "Play".',
        ar: 'يظهر الصوت والفيديو في «مواد المختبر». اختر ملفًا من القائمة واضغط «تشغيل».',
        ur: 'آڈیو اور ویڈیو "لیب مواد" میں آتی ہیں۔ فہرست سے فائل چن کر "چلائیں" دبائیں۔',
      },
      {
        en: 'If it says "Self-paced", you control it: repeat one file, play the list continuously, or change the speed.',
        ar: 'إذا ظهر «تحكم ذاتي» فأنت تتحكم: كرّر ملفًا، أو شغّل القائمة متتابعة، أو غيّر السرعة.',
        ur: 'اگر "اپنی رفتار" لکھا ہو تو کنٹرول آپ کے پاس ہے: ایک فائل دہرائیں، پوری فہرست مسلسل چلائیں یا رفتار بدلیں۔',
      },
      {
        en: 'Press "Practise and compare" under a self-paced file to record your voice with it and compare the two pitch lines.',
        ar: 'اضغط «تدرّب وقارن» تحت ملف «تحكم ذاتي» لتسجيل صوتك معه ومقارنة خطي النبرة.',
        ur: '"اپنی رفتار" والی فائل کے نیچے "مشق اور موازنہ" دبائیں، اس کے ساتھ اپنی آواز ریکارڈ کریں اور دونوں پچ لکیروں کا موازنہ کریں۔',
      },
      {
        en: 'If it says "Teacher-led", the professor plays and pauses it for the whole class.',
        ar: 'إذا ظهر «بقيادة الأستاذ» فإن الأستاذ يشغّله ويوقفه للفصل كله.',
        ur: 'اگر "پروفیسر کنٹرول" لکھا ہو تو پروفیسر پوری کلاس کے لیے اسے چلاتے اور روکتے ہیں۔',
      },
      {
        en: 'Documents (PDF, Word, slides) appear in their own list. Press "Open" to read, or "Download" to save a copy.',
        ar: 'تظهر المستندات (PDF وWord والعروض) في قائمة خاصة. اضغط «فتح» للقراءة أو «تنزيل» لحفظ نسخة.',
        ur: 'دستاویزات (PDF، Word، سلائیڈز) الگ فہرست میں آتی ہیں۔ پڑھنے کے لیے "کھولیں" یا کاپی کے لیے "ڈاؤن لوڈ" دبائیں۔',
      },
      {
        en: 'Your professor can also open a document on your screen. It then follows the professor and closes by itself.',
        ar: 'يمكن للأستاذ أيضًا فتح مستند على شاشتك. يتبع المستند حينها الأستاذ ويُغلق تلقائيًا.',
        ur: 'پروفیسر خود بھی آپ کی اسکرین پر دستاویز کھول سکتے ہیں۔ پھر وہ پروفیسر کے ساتھ چلتی ہے اور خود بند ہو جاتی ہے۔',
      },
    ],
    tip: {
      en: 'When the professor broadcasts a live lesson, it opens on your screen automatically. You can raise your hand or call the professor from there.',
      ar: 'عندما يبث الأستاذ درسًا مباشرًا يُفتح على شاشتك تلقائيًا، ويمكنك من هناك رفع يدك أو الاتصال بالأستاذ.',
      ur: 'جب پروفیسر لائیو سبق براڈکاسٹ کرتے ہیں تو وہ آپ کی اسکرین پر خود کھل جاتا ہے۔ وہیں سے آپ ہاتھ اٹھا سکتے ہیں یا پروفیسر کو کال کر سکتے ہیں۔',
    },
  },
  {
    id: 'classmate',
    icon: Video,
    title: { en: 'Practising with a classmate', ar: 'التدرّب مع زميل', ur: 'ہم جماعت کے ساتھ مشق' },
    summary: {
      en: 'Have a video conversation in Arabic with another cabin.',
      ar: 'أجرِ محادثة فيديو بالعربية مع كابينة أخرى.',
      ur: 'کسی دوسرے کیبن کے ساتھ عربی میں ویڈیو گفتگو کریں۔',
    },
    steps: [
      {
        en: 'In "Practice with a classmate", choose the cabin number of your partner.',
        ar: 'في «التدرّب مع زميل» اختر رقم كابينة زميلك.',
        ur: '"ہم جماعت کے ساتھ مشق" میں اپنے ساتھی کا کیبن نمبر چنیں۔',
      },
      {
        en: 'Press "Call cabin …". Your classmate sees the call and can accept or decline it.',
        ar: 'اضغط «مكالمة الكابينة …». يرى زميلك المكالمة ويمكنه قبولها أو رفضها.',
        ur: '"کیبن … کو کال کریں" دبائیں۔ آپ کے ساتھی کو کال نظر آئے گی اور وہ قبول یا مسترد کر سکتا ہے۔',
      },
      {
        en: 'This section only appears when your professor has allowed classmate calls for your cabin.',
        ar: 'يظهر هذا القسم فقط عندما يسمح الأستاذ بمكالمات الزملاء لكابينتك.',
        ur: 'یہ سیکشن صرف اسی وقت نظر آتا ہے جب پروفیسر آپ کے کیبن کے لیے ہم جماعت کالز کی اجازت دے۔',
      },
    ],
  },
];
