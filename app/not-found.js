import Link from 'next/link';
import ErrorScreen from './ErrorScreen';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <ErrorScreen code="404" title="This page slithered away" text="We looked under every apple. There is nothing at this address.">
      <Link href="/" className="btn primary lg">Back to the game</Link>
    </ErrorScreen>
  );
}
