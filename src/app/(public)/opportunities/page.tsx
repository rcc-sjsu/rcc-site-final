import type { Metadata } from 'next';
import { connection } from 'next/server';
import { ArrowRight, ArrowUpRight, BriefcaseBusiness, CalendarDays } from 'lucide-react';
import PageHero from '@/components/PageHero';
import heroImage from '@/public/images/exploring-responsible-computing-careers.jpg';
import SectionHeading from '@/components/SectionHeading';
import { Badge } from '@/components/ui/badge';
import { LinkButton } from '@/components/ui/button';
import { PixelCta, TickButton } from '@/components/ui/pixel-button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { formatListingDate } from '@/lib/officers/dates';
import { publicListings } from '@/lib/officers/listings';
import { safeExternalUrl, safeImageUrl } from '@/lib/officers/url';

export const metadata: Metadata = {
  title: 'Opportunities | Responsible Computing Club',
  description: 'Fellowships, roles, and campus programs curated by the Responsible Computing Club at SJSU.',
};

export default async function OpportunitiesPage() {
  await connection();
  const opportunities = await publicListings('opportunity');

  return (
    <div className="min-h-[calc(100svh-4rem)] bg-muted">
      <PageHero
        image={heroImage}
        badge={opportunities.length > 0 ? `Opportunities · ${opportunities.length} open` : 'Opportunities'}
        title="Build your path in"
        accent="ethical tech."
        description="Fellowships, roles, and campus programs curated by the Responsible Computing Club for students across every major."
      >
        <PixelCta href="/events" className="font-mono text-sm tracking-wide uppercase">
          Browse events
        </PixelCta>
        <TickButton href="/contact">Contact RCC</TickButton>
      </PageHero>

      <section className="py-16 sm:py-20" aria-labelledby="open-opportunities-heading">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-6 sm:px-10">
          <SectionHeading
            id="open-opportunities-heading"
            eyebrow="Open now"
            title="Current opportunities"
            description={
              opportunities.length > 0
                ? `${opportunities.length} ${opportunities.length === 1 ? 'listing' : 'listings'} accepting applications.`
                : undefined
            }
          />

          {opportunities.length ? (
            <div className="grid gap-5 sm:grid-cols-2">
              {opportunities.map((opportunity) => {
                const href = safeExternalUrl(opportunity.link);
                const cover = safeImageUrl(opportunity.image_url);
                return (
                  <article key={opportunity.id} className="h-full">
                    <Card className="h-full gap-0 overflow-hidden py-0 shadow-none ring-1 ring-foreground/10">
                      {cover && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={cover}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="aspect-[16/9] w-full border-b object-cover"
                        />
                      )}
                      <CardHeader className="gap-3 pt-5 pb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {opportunity.end_date ? (
                            <Badge variant="accent" className="border-primary/15 font-medium">
                              <CalendarDays aria-hidden />
                              <span>
                                Apply by{' '}
                                <time dateTime={opportunity.end_date}>{formatListingDate(opportunity.end_date)}</time>
                              </span>
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="font-normal text-muted-foreground">
                              Rolling deadline
                            </Badge>
                          )}
                        </div>
                        <CardTitle className="text-lg leading-snug font-semibold tracking-tight text-foreground">
                          <h3>{opportunity.title}</h3>
                        </CardTitle>
                      </CardHeader>

                      <CardContent className="flex-1 pb-5">
                        {opportunity.description ? (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
                            {opportunity.description}
                          </p>
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            Visit the application link for full details and eligibility.
                          </p>
                        )}
                      </CardContent>

                      {href && (
                        <CardFooter className="border-t bg-muted/35 py-3">
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-primary outline-none hover:text-highlight hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                          >
                            Application details
                            <span className="sr-only"> for {opportunity.title} (opens in a new tab)</span>
                            <ArrowUpRight
                              aria-hidden
                              className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                            />
                          </a>
                        </CardFooter>
                      )}
                    </Card>
                  </article>
                );
              })}
            </div>
          ) : (
            <Card className="mx-auto w-full max-w-xl items-center gap-4 px-6 py-12 text-center shadow-none ring-1 ring-border">
              <span className="flex size-12 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                <BriefcaseBusiness aria-hidden className="size-5" />
              </span>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-foreground">No open opportunities right now</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Check back soon for new fellowships, student roles, and programs—or explore upcoming RCC events.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <LinkButton href="/events" size="xlg">
                  Explore events <ArrowRight aria-hidden />
                </LinkButton>
                <LinkButton href="/contact" variant="outline" size="xlg">
                  Get in touch
                </LinkButton>
              </div>
            </Card>
          )}
        </div>
      </section>
    </div>
  );
}
