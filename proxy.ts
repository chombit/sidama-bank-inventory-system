import { NextResponse, type NextRequest } from 'next/server'

// Optimistic redirect only. Real authorization happens server-side in every page and action.
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has('sb_session')
  const { pathname } = request.nextUrl
  if (!hasSession && pathname !== '/login') {
    return NextResponse.redirect(new URL('/login', request.url))
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|.*\\.(?:png|svg|jpg|ico)$).*)'],
}
