import { auth } from '@/lib/auth'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'

function getSafeRedirectPath(redirectParam?: string): string {
  if (!redirectParam || !redirectParam.startsWith('/') || redirectParam.startsWith('//')) {
    return '/'
  }
  return redirectParam
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>
}) {
  const { redirect: redirectParam } = await searchParams
  const redirectTo = getSafeRedirectPath(redirectParam)
  const session = await auth.api.getSession({ headers: await headers() })
  if (session?.user) redirect(redirectTo)
  return <AuthForm mode="sign-in" redirectTo={redirectTo} />
}
