import './globals.css';
export const metadata = { title: 'Snake Stake', description: 'Eat, grow, cash out before the poison.' };
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#070b14' };
export default function Layout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
