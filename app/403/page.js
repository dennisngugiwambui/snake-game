import Link from 'next/link';
import ErrorScreen from '../ErrorScreen';

export const metadata = { title: 'No access', robots: { index: false } };

export default function Forbidden() {
  return (
    <ErrorScreen code="403" mood="stern" title="You can't go in there" text="Your account does not have access to this page.">
      <Link href="/" className="btn primary lg">Back to the game</Link>
    </ErrorScreen>
  );
}
