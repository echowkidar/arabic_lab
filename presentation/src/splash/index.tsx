// The moving picture of the app's start screen: `node tools/render-splash.mjs`.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AbsoluteFill, Composition, continueRender, delayRender, registerRoot, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { DURATION, openStage, type Stage } from './stage';

const Splash: React.FC = () => {
  const frame = useCurrentFrame(), { width, height, fps } = useVideoConfig(), ref = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage | null>(null), [handle] = useState(() => delayRender('building the scenes', { timeoutInMilliseconds: 200000 }));
  useEffect(() => { void openStage(ref.current!, width, height, staticFile('fonts/amiri-arabic-700-normal.woff2')).then(setStage); }, [width, height]);
  useLayoutEffect(() => { if (stage) { stage.render(frame / fps); continueRender(handle); } }, [stage, frame, fps, handle]);
  return <AbsoluteFill style={{ background: '#000' }}><canvas ref={ref} width={width} height={height} style={{ width, height }} /></AbsoluteFill>;
};

const Root: React.FC = () => <Composition id="Splash" component={Splash} durationInFrames={Math.round(DURATION * 30)} fps={30} width={1920} height={1080} />;
registerRoot(Root);
