# Arabic Lab — Production Rebuild Notes (what changed & how to test)

Yeh rebuild aapke bataye saare issues + report ke bugs theek karta hai. Media ab
**real WebRTC** par hai (Socket.IO sirf signaling), isliye audio/video me lag
na ke barabar hai.

## Bade badlav (summary)
- **Transport:** monitoring (single-view), 1:1 calls, aur broadcast ab WebRTC
  peer connections par (perfect-negotiation). Grid me 25-cabin overview ke liye
  halka JPEG thumbnail (~1 fps) rehta hai — yeh overview ke liye hai, lag ka
  source nahi.
- **Desktop/system audio:** Electron ab `getDisplayMedia` par
  `audio:'loopback'` deta hai, aur client mic + system audio ko ek track me mix
  karta hai. Ab student/professor jo file ya video desktop par bajaye, uski
  awaaz doosri taraf sunai deti hai (calls, monitoring, broadcast — teeno me).
- **Webcam continuous:** student login par mic + webcam auto-on; professor ko
  monitoring/broadcast me webcam PiP track milta hai (alag se chaalu karne ki
  zaroorat nahi).
- **Auto-receive:** professor student ko call kare to student side **apne-aap
  receive** ho jata hai.
- **Non-intrusive incoming call:** student professor ko call kare to professor
  ko ek chhota corner toast (accept/reject) milta hai — desktop block nahi hota.
- **Practice media:** professor audio/video file push kar sakta hai; student
  apne PC par play/pause/repeat/seek/speed control karta hai (student-paced) ya
  professor sabke liye sync play/pause kare (teacher-led).
- **Security:** Socket.IO par ab **JWT auth** — role/cabin token se, client se
  nahi. Cabin frames sirf us cabin ka owner bhej sakta hai.
- **Fixed bugs:** "ek call khatam hone par sabki calls katna" theek; recording
  ab asli live stream + audio capture karti hai (blank nahi); fake random audio
  levels hata diye; 40ms CPU-spike loop hata diya.

## Nayi/badli files
- Client services: `rtcConfig.ts`, `mediaCapture.ts`, `rtcEngine.ts` (naye),
  `socket.ts` (JWT auth), `api.ts` (+practice media).
- Client components: `App.tsx`, `Navbar.tsx`, `CallModal.tsx`,
  `IncomingCallToast.tsx` (naya), `StudentCabinView.tsx`, `SilentMonitorModal.tsx`,
  `BroadcastStudioModal.tsx`, `BroadcastViewerModal.tsx`,
  `PracticePlayer.tsx` (naya), `PracticeMediaModal.tsx` (naya).
- Server: `socket.ts` (auth + WebRTC relay + control + fixes),
  `controllers/media.controller.ts` (naya), `server.ts` (media routes/static).
- Electron: `main.cjs` (loopback audio, configurable LAN origins).

## Passwords aur login key (server update karne se PEHLE)
Purane versions mein default passwords login page par dikhte the aur login key git
mein thi. Dono hata diye gaye hain, lekin jo password pehle public ho chuka hai woh
badalna zaroori hai:

1. `docker-compose.yml` wale folder mein `.env.example` ko `.env` naam se copy karein
   aur teen naye password likhein: `ADMIN_PASSWORD`, `PROFESSOR_PASSWORD`,
   `CABIN_PASSWORD`. Ye file git mein nahi jaati.
2. Class ke time ke bahar, server computer ke terminal mein usi folder se
   `docker compose up -d --build` chalayein. Us ke baad **har PC par ek baar dobara
   login** karna hoga, kyunki login key badal gayi hai.
3. Wahin `docker compose logs server` chalayein: "still use the OLD PUBLIC password" na dikhe.

Yaad rakhein:
- Update sirf un accounts ka password badalta hai jo abhi bhi purane public password par
  hain. App mein badla hua password, band kiya hua account aur cabin number waise hi
  rehte hain (pehle har restart par sab wapas default ho jata tha).
- Login key server khud banata hai aur database ke saath rakhta hai
  (`prisma/.jwt-secret`, wahi Docker volume).
- Password badalna: Users → "Change my password". Badalte hi us account ke saare
  purane login band ho jate hain.
- 10 galat password ke baad us account mein naye PC/browser se 5 minute tak login nahi
  hota. Jis browser par us account se pehle login ho chuka hai woh is se nahi rukta, isliye
  koi doosra banda galat password daal kar professor ka login band nahi kar sakta.
- Sab cabins ka password ek sath: Users → "New password for all cabins". Saare cabin PC sign-out ho jate hain
  aur har ek par naye password se login karna hota hai, isliye class ke time ke bahar karein.
- **Password bhool gaye:** cabin ka password professor ya admin app mein reset kare. Admin ya
  professor ka apna password bhool jaye to server computer par, `docker-compose.yml` wale
  folder mein ye command naya password bana kar dikhata hai:
  `docker compose exec server node dist/seed.js --reset-password admin`

## Labs aur licence (app owner)
Ek hi website par kai labs chal sakti hain. Har lab ke cabins, students, files, recordings,
calls aur settings alag hain: ek lab ka professor doosri lab ka kuch nahi dekh sakta, chahe
dono ek hi network par hon. Har lab apni licence key se cabins chalu karti hai.

**Is version ka pehla update (class ke time ke bahar):**
1. Settings mein `OWNER_PASSWORD` likhein (Portainer: stack → "Environment variables";
   warna `.env`). Khaali chhorne par random password server ke log mein ek baar dikhta hai.
2. Update karein. Purana database pehle apni copy banata hai (`backup-before-labs-….db`,
   database ke saath usi volume mein), phir sab purana data pehli lab ka ho jata hai.
3. **Ab 40 cabins dikhte hain aur sab band hain**, jab tak key na daali jaye. Professor ka
   apna hissa (files, recordings, settings) bina key ke bhi chalta hai.
4. Website par `owner` naam se login karein → "Issue key" → cabins ki ginti (10, 20, 40 …)
   → "Copy message" se key professor ko bhejein.
5. Professor: upar "Licence" → key → "Check key" → "Activate". Cabins usi waqt chalu ho
   jate hain; jo cabin PC pehle se login hain woh khud khul jate hain.

**Yaad rakhein:**
- Key ek hi baar istemal hoti hai aur lifetime hai. Doosri key jud jaati hai: 10 + 20 = 30.
  Ek key mein zyada se zyada 100 cabins, ek lab mein 200.
- Cabins hamesha 1 se shuru hote hain: 30 ki licence = cabin 1 se 30.
- Owner key ko "Block" kar sakta hai (cabins usi waqt band, data mehfooz) aur "Unblock" bhi.
  Test wali blocked key "Hide from professor" se professor ki list se hat jati hai.
- **Nayi lab:** owner "New lab" se banaye, ya lab khud login page par "New lab? Start with a
  licence key" se shuru kare. Uske cabins `<code>-cabin01` jaise naam se login karte hain.
- Owner sirf labs, professors aur keys dekhta hai; kisi lab ki class, screen ya recording nahi.
- Owner ka password bhool jaye: `docker compose exec server node dist/seed.js --reset-password owner`
  (Portainer: `arabic_lab_server` → Console → `node dist/seed.js --reset-password owner`).
- Calls aur screen seedhe lab ke PCs ke beech chalte hain. Files, recordings aur cabins ki
  chhoti jhalak server se guzarti hain, isliye zyada labs = server par zyada disk.
- Apne PC par purane database ke saath: ek baar `npm --prefix server run db:update`.
- Test: `npm --prefix server run build`, phir `npm --prefix server test` (apna alag database banata hai).

## Internet jane par: app khud lab network par
Ek hi server ke do pate hain: internet wala (`https://arabic.echowkidar.in`) aur lab ke andar wala (`http://10.0.93.68:8080`).
- Sirf desktop app me (`client/src/services/labNetwork.ts`): agar chalta hua pata lagataar jawab na de (ya har jawab me 4 second se
  zyada lage) aur doosra pata chal raha ho, to app aadhe minute ke andar khud doosre pate par chali jati hai, login aur settings ke sath.
- Call, broadcast ya bina save ki recording beech me nahi kategi: professor ko "Change now" button milta hai, warna kaam khatam
  hone par app khud jati hai. Professor ki call me student ko button nahi dikhta.
- Chalti call server ke baghair bhi chalti hai, aur connection wapas aane par nahi kat-ti (`client/src/services/callLine.ts`, server me
  `call-peer-lost` / `call-resume`). Call tab khatam hoti hai jab awaaz aur video hi band ho jayen. Server khud restart ho to call kat-ti hai.
- Wapas internet wale pate par (encrypted hai): jab internet 5 minute se theek ho aur 10 minute se koi PC par kuch na kar raha ho.
- Login sath le jane ka code sirf ek bar aur ek minute tak chalta hai (`server/src/controllers/handover.controller.ts`).
- Pata ya domain badle to do jagah badlein: `client/src/services/labNetwork.ts` aur `electron/main.cjs` (phir nayi exe).

## Naye optional env vars
Client (`.env` ya build-time):
- `VITE_STUN_URLS` — comma list (default Google STUN).
- `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_PASSWORD` — agar cabins
  alag subnet/VLAN par ho to self-hosted coturn (infra me pehle se defined).
Electron:
- `LAB_LAN_ORIGINS` — insecure-origin whitelist (default me LAN IP + localhost).
Server:
- `MEDIA_DIR` — practice media folder (default `./uploads/media`).
- `OWNER_PASSWORD`, `ADMIN_PASSWORD`, `PROFESSOR_PASSWORD`, `CABIN_PASSWORD`, `JWT_SECRET` — upar dekhein.

## Build (aapki Windows machine par)
```
cd client && npm run build
cd ../server && npm run build
npm run dist:win   # (root) Electron installer banane ke liye
```
Start screen (Kaaba, Madina) exe ke andar bhi pack hota hai (`electron/start`, `dist:win` khud banata hai), isliye
film ya us ka likha hua badalne par website ke sath naya installer bhi chahiye. Exe ka naya version: number paanch
jagah badlein (`electron/main.cjs`, `installer.iss`, `client/src/constants/version.ts`, `server/src/server.ts`,
`server/downloads/version.json`).
(Is Linux bridge me vite ka `rollup` native binary missing tha, isliye yahan
bundle verification alternate folder me chalayi — Windows par seedha chalega.
TypeScript dono taraf clean compile hota hai.)

## Lab hardware test checklist (zaroori — live A/V yahीं validate hoga)
1. Professor + 2 student cabins (Electron app) login karein.
2. **Monitoring:** professor kisi cabin ka Monitor khole → live screen + webcam
   PiP + awaaz aani chahiye. Student apne desktop par koi video chalaye → uski
   awaaz professor ko aani chahiye.
3. **Auto-receive:** professor student ko call kare → student side bina click
   ke connect ho jaye.
4. **Non-intrusive:** student professor ko call kare → professor ko corner toast
   mile, grid chalta rahe.
5. **Screen share in call:** call me professor screen share + file play kare →
   student ko screen + awaaz dono.
6. **Broadcast:** "Class Broadcast" → selected/all cabins me professor screen +
   voice + desktop audio + webcam PiP.
7. **Practice media:** "Practice Media" se audio upload → push → student side
   player me play/pause/repeat. "Teacher-led" me professor ka play/pause sab par.
8. **Recording:** monitor me Record → ruk kar Recordings me screen+audio ke saath
   save hona chahiye (blank nahi).

## Start screen (splash)
- App khulte hi ~7 second ki animation: Khana Kaba (raat), phir Masjid-e-Nabawi
  (subah), upar Bismillah aur app ka naam. App kholne
  aur page refresh karne par har baar; jab app khud reload ho tab nahi
  (`client/public/start.js`). Koi bhi key/click se aage. Windows me
  "animation effects" band hon (lab PC, Remote Desktop) tab bhi chalti hai. Video na
  chale to ek tasveer dheere dheere hilti hai (wajah browser console me).
- Code: `client/src/components/Splash.tsx`. Manzar (three.js, koi photo nahi):
  `presentation/src/splash/`. Dobara banane ke liye `presentation` folder me
  `npm ci`, phir `node tools/render-splash.mjs` (ffmpeg chahiye).

## Known limitations / recommendations
- **Mesh scaling:** live WebRTC monitoring single-cabin focus ke liye hai (grid
  thumbnails se continuous overview). Agar aapko ek saath **25 cabins ka live HD
  A/V** chahiye, to self-hosted **LiveKit SFU** (infra/ me pehle se defined)
  adopt karein — mesh me ek professor PC par 25 live inbound+outbound streams
  bhaari pad sakte hain. Current design production LAN ke liye theek hai.
- **TURN:** flat LAN par zaroorat nahi; multi-subnet/VLAN par coturn set karein
  aur `VITE_TURN_*` dein.
- **Electron 22 (EOL):** latest LTS par upgrade recommended (behtar loopback-audio
  + WebRTC support).
- `infra/docker-compose.yml` (abhi istemal mein nahi) ke DB/MinIO passwords ab bhi git
  mein hain: use karne se pehle badlein.
