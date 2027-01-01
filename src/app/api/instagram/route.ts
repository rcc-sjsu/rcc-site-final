//fetches posts from instagram API
//need to set up instagram access token in .env file
//when deploying to register app in Meta Developer portal
//and go through app review
//100 api rate limit per hour
//login by using Oauth(uer login)

import { NextResponse } from 'next/server';

const UNAVAILABLE = { error: 'Instagram posts are unavailable right now.' };

export async function GET() {
  try {
    const instagramAccessToken = process.env.INSTAGRAM_ACCESS_TOKEN; //access token for instagram API

    if (!instagramAccessToken) {
      return NextResponse.json(UNAVAILABLE, { status: 503 });
    }

    //fetch posts from ig using basic display api
    //need to make sure posts are refreshed when new posts are added
    const url = new URL('https://graph.instagram.com/me/media');
    url.search = new URLSearchParams({
      fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp',
      access_token: instagramAccessToken,
    }).toString();
    const response = await fetch(url, { next: { revalidate: 3600 } }); // keep data for 1 hour to reduce api calls

    if (!response.ok) {
      // Graph API errors can include token and app details; keep them out of
      // responses and logs.
      console.error('Instagram API request failed.', response.status);
      return NextResponse.json(UNAVAILABLE, { status: 502 });
    }

    const data = (await response.json()) as { data?: unknown };

    //return Instagram posts
    return NextResponse.json({ posts: Array.isArray(data.data) ? data.data : [] });
  } catch (error) {
    console.error('Instagram API request failed.', error instanceof Error ? error.name : 'unknown error');
    return NextResponse.json(UNAVAILABLE, { status: 502 });
  }
}
