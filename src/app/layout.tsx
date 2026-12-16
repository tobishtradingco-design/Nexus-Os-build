import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Nexpulse Dynamics OS',
  description: 'Nexpulse Dynamics Ltd — Agency operating system, field control, talent lookbooks, and M-Pesa payroll',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
