'use client';

import { ArrowRightIcon, ClockIcon, MapPinIcon, UsersIcon, VideoIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { isEventPast, type RccEvent } from '../data/Events';
import EventCover from './EventCover';
import { AddToCalendarLink, EventDetail } from './EventDetail';
import ListingDescription from '@/components/ListingDescription';

/** Event details popup; `trigger` is the element that opens it (rendered with any `children` inside). */
export default function EventDetailsDialog({
  event,
  trigger,
  children,
}: {
  event: RccEvent;
  trigger: React.ReactElement;
  children?: React.ReactNode;
}) {
  const past = isEventPast(event);

  return (
    <Dialog>
      <DialogTrigger render={trigger}>{children}</DialogTrigger>

      <DialogContent
        showCloseButton={false}
        className="flex max-h-[min(92svh,54rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <DialogClose
          aria-label="Close"
          className="absolute top-3 right-3 z-10 flex size-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-colors outline-none hover:bg-black/60 focus-visible:ring-3 focus-visible:ring-white/70"
        >
          <XIcon aria-hidden className="size-4" />
        </DialogClose>

        {/* the cover scrolls away with the details, so long descriptions get the whole height */}
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          <EventCover
            event={event}
            sizes="(min-width: 640px) 672px, 100vw"
            compact
            fit="contain"
            className={event.imageURL ? 'aspect-[16/10] max-h-[42svh] w-full' : 'aspect-[16/6] w-full'}
          />

          <div className="flex flex-col gap-5 px-5 pt-5 pb-6 sm:px-7 sm:pt-6">
            <DialogHeader className="gap-2.5">
              <span className="flex flex-wrap items-center gap-2">
                <Badge variant="accent">{event.date}</Badge>
                {event.tentative && <Badge variant="outline">Tentative</Badge>}
                {past && <Badge variant="outline">Ended</Badge>}
              </span>
              <DialogTitle className="text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-[1.7rem]">
                {event.title}
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {event.kind} · Hosted by RCC {event.team}
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/60 p-4">
              <EventDetail icon={ClockIcon}>{event.time ?? 'Time TBA'}</EventDetail>
              <EventDetail icon={MapPinIcon}>{event.location ?? 'Location TBA'}</EventDetail>
              {event.partners && <EventDetail icon={UsersIcon}>With {event.partners}</EventDetail>}
              {event.zoomURL && <EventDetail icon={VideoIcon}>Also streaming on Zoom</EventDetail>}
            </div>

            {event.descriptionMarkdown ? (
              <ListingDescription markdown={event.descriptionMarkdown} className="text-foreground/85" />
            ) : (
              event.description?.map((paragraph) => (
                <p key={paragraph} className="text-[15px] leading-7 whitespace-pre-line text-foreground/85">
                  {paragraph}
                </p>
              ))
            )}

            {event.highlights && (
              <ul className="flex flex-col gap-2 text-[15px] leading-6 text-foreground/85">
                {event.highlights.map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span aria-hidden className="mt-1.5 size-1.5 shrink-0 bg-highlight" />
                    {item}
                  </li>
                ))}
              </ul>
            )}

            {!event.description && !past && (
              <p className="text-sm text-muted-foreground">More details are on the way. Check back soon!</p>
            )}
          </div>
        </div>

        <DialogFooter className="m-0 shrink-0 border-t sm:items-center">
          {!event.rsvpURL && !past && (
            <span className="text-center text-xs text-muted-foreground sm:mr-auto">RSVP link coming soon</span>
          )}
          <DialogClose className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Close</DialogClose>
          {!past && <AddToCalendarLink event={event} />}
          {!past && event.zoomURL && (
            <a
              href={event.zoomURL}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'text-sm')}
            >
              <VideoIcon aria-hidden />
              Zoom
            </a>
          )}
          {!past && event.rsvpURL && (
            <a
              href={event.rsvpURL}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ size: 'sm' }), 'text-sm text-primary-foreground')}
            >
              RSVP
              <ArrowRightIcon aria-hidden />
            </a>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
