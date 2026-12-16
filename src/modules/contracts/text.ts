import crypto from 'crypto';

export const NDA_TEXT = `CONFIDENTIALITY AGREEMENT
You agree not to disclose, photograph, or share any information about the client, product, venue, or campaign brief before public release, and to return all branded materials after the shift. Breach may result in removal from the talent pool and recovery of losses.`;

export const GIG_TEXT = `GIG ENGAGEMENT TERMS
You are engaged as an independent casual worker for the shift stated. Pay is released after verified attendance and return of all issued uniforms and equipment. Statutory and withholding deductions apply as required by law.`;

export const contractHash = () => crypto.createHash('sha256').update(GIG_TEXT + NDA_TEXT).digest('hex');

