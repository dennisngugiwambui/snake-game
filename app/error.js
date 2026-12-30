'use client';
import { useEffect } from 'react';
import ErrorScreen from './ErrorScreen';

export default function Error({ error, retry }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <ErrorScreen code="500" mood="dizzy" title="Something tied us in a knot" text="That is on our side, not yours. Try again in a moment.">
      <button className="btn primary lg" onClick={() => retry()}>Try again</button>
      <a href="/" className="btn lg">Back to the game</a>
    </ErrorScreen>
  );
}
