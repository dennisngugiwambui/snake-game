'use client';
// Used only when the root layout itself fails, so it brings its own <html> and styles.
import './globals.css';
import Error from './error';

export default function GlobalError(props) {
  return <html lang="en"><body><Error {...props} /></body></html>;
}
