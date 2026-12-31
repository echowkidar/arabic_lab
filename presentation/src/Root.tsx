import React from 'react';
import { Composition } from 'remotion';
import { Cast } from './Cast';
import { Film } from './Film';
import { TL } from './lib/core';
export const Root: React.FC = () => (<>
  <Composition id="Film" component={Film} durationInFrames={TL.frames} fps={30} width={1920} height={1080} defaultProps={{ audio: true }} />
  <Composition id="Cast" component={Cast} durationInFrames={1} fps={30} width={1280} height={720} />
</>);
