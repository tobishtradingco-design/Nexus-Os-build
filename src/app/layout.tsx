import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Nexpulse Dynamics | Agency OS', description: 'Agency operations, field control and campaign intelligence for Nexpulse Dynamics.' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}

