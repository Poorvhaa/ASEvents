export const auth = {
  async getSession() {
    try {
      const res = await fetch('/api/admin/session', { credentials: 'include' })
      if (!res.ok) return null
      const data = await res.json()
      return data.authenticated ? { user: { email: 'admin@asevents.in', role: 'admin' } } : null
    } catch {
      return null
    }
  },
  async signOut() {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' })
  },
}

export const authClient = {
  signIn: {
    email: async ({ email, password }: { email: string; password: string }) => {
      let res: Response
      try {
        res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email, password }),
        })
      } catch {
        return {
          error: {
            message: 'Unable to reach the server. Please check your connection and try again.',
          },
        }
      }

      const contentType = res.headers.get('content-type') || ''
      const isJson = contentType.includes('application/json')
      const data = isJson ? await res.json().catch(() => null) : null

      if (!res.ok) {
        if (data && typeof data.error === 'string' && data.error.trim()) {
          return { error: { message: data.error } }
        }
        if (res.status === 429) {
          return { error: { message: 'Too many login attempts. Please wait a moment and try again.' } }
        }
        if (res.status >= 500) {
          return { error: { message: 'Server error while signing in. Please try again.' } }
        }
        if (!isJson && (res.status === 401 || res.status === 403)) {
          return {
            error: {
              message: `Authentication request was blocked (HTTP ${res.status}).`,
            },
          }
        }
        return { error: { message: 'Invalid email or password.' } }
      }

      if (!data || data.success !== true) {
        return {
          error: {
            message: 'Unexpected response from authentication server. Please try again.',
          },
        }
      }

      return { error: null }
    },
  },
  signUp: {
    email: async (options?: { email?: string; password?: string; name?: string }) => ({
      error: { message: 'Sign up is disabled. Contact administrator.' },
    }),
  },
}
