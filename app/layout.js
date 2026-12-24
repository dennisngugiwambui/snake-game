import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { ToastProvider } from './ui';
const font = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font' });
export const metadata = { title: 'Snake Stake', description: 'Eat, grow and cash out before the poison.' };
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b0f1a' };
export default function Layout({ children }) {
  return <html lang="en" className={font.variable}><body><ToastProvider>{children}</ToastProvider></body></html>;
}
