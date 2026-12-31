// Capture-only stand-ins for camera, microphone and screen: a drawn avatar, a quiet tone, a lesson image.
(() => {
  const demo = window.__demo || {};
  const md = navigator.mediaDevices;
  if (!md) return;

  function avatar(kind) {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const g = c.getContext('2d');
    const P = kind === 'professor'
      ? { bg1: '#1e3a5f', bg2: '#0f1f36', body: '#334155', head: '#d9a47a', hair: '#3f3f46', collar: '#e2e8f0', beard: true }
      : { bg1: '#115e4b', bg2: '#082f27', body: '#0e7490', head: '#e0ac82', hair: '#1f2937', collar: '#f1f5f9', beard: false };
    let t = 0;
    const draw = () => {
      t += 1;
      const bob = Math.sin(t / 7) * 3;
      const bg = g.createLinearGradient(0, 0, 640, 480);
      bg.addColorStop(0, P.bg1); bg.addColorStop(1, P.bg2);
      g.fillStyle = bg; g.fillRect(0, 0, 640, 480);
      g.fillStyle = 'rgba(255,255,255,.05)';
      g.beginPath(); g.arc(320, 230, 200, 0, 7); g.fill();
      g.fillStyle = P.body;
      g.beginPath(); g.moveTo(140, 480); g.bezierCurveTo(150, 340, 230, 318, 320, 318); g.bezierCurveTo(410, 318, 490, 340, 500, 480); g.fill();
      g.fillStyle = P.collar;
      g.beginPath(); g.moveTo(276, 320); g.lineTo(320, 372); g.lineTo(364, 320); g.closePath(); g.fill();
      g.fillStyle = P.head; g.fillRect(292, 262 + bob, 56, 66);
      g.beginPath(); g.ellipse(320, 200 + bob, 78, 92, 0, 0, 7); g.fill();
      g.fillStyle = P.hair;
      g.beginPath(); g.ellipse(320, 160 + bob, 84, 60, 0, Math.PI, Math.PI * 2); g.fill();
      if (P.beard) { g.beginPath(); g.ellipse(320, 248 + bob, 62, 48, 0, 0, Math.PI); g.fill(); }
      g.fillStyle = P.hair;
      for (const x of [291, 349]) { g.beginPath(); g.arc(x, 196 + bob, 6, 0, 7); g.fill(); }
      g.strokeStyle = P.beard ? '#e2b08a' : '#9a5b3c'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.arc(320, 228 + bob, 22, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke();
    };
    draw();
    setInterval(draw, 80);
    return c.captureStream(12);
  }

  function tone() {
    const ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.02;
    osc.frequency.value = 180;
    osc.connect(gain); gain.connect(dest); osc.start();
    ctx.resume().catch(() => {});
    return dest.stream;
  }

  md.getUserMedia = async (q) => {
    const out = new MediaStream();
    if (q && q.audio) tone().getAudioTracks().forEach((t) => out.addTrack(t));
    if (q && q.video) avatar(demo.avatar).getVideoTracks().forEach((t) => out.addTrack(t));
    return out;
  };

  md.getDisplayMedia = async () => {
    const img = new Image();
    img.src = demo.screen;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1280; c.height = 720;
    const g = c.getContext('2d');
    const draw = () => g.drawImage(img, 0, 0, 1280, 720);
    draw();
    setInterval(draw, 100);
    return c.captureStream(10);
  };

  md.enumerateDevices = async () => [
    { kind: 'audioinput', deviceId: 'default', groupId: 'a', label: 'Headset Microphone' },
    { kind: 'videoinput', deviceId: 'cam', groupId: 'b', label: 'Webcam' },
  ];
})();
