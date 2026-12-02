import { clerkMiddleware } from '@clerk/nextjs/server';

// Makes the session available to pages. Each page decides what signed-out visitors see.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Every route except Next.js internals and static files.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
    '/__clerk/(.*)',
  ],
};
