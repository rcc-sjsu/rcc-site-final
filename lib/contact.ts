import { z } from 'zod';

// Check the original value before trimming so leading and trailing CR/LF are rejected.
const emailMetadata = z.string().refine((value) => !/[\r\n]/.test(value), 'Use a single line.');

export const contactFormSchema = z.object({
  fullName: emailMetadata.pipe(z.string().trim().min(1, 'Please enter your name.').max(100, 'Name is too long.')),
  email: emailMetadata.pipe(
    z.string().trim().email('Please enter a valid email address.').max(254, 'Email address is too long.')
  ),
  subject: emailMetadata.pipe(z.string().trim().min(1, 'Please enter a subject.').max(150, 'Subject is too long.')),
  message: z.string().trim().min(1, 'Please enter a message.').max(5_000, 'Message is too long.'),
  website: z.string().max(200).optional(),
});

export type ContactFormValues = z.infer<typeof contactFormSchema>;
