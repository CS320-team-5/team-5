import { supabase } from '../lib/supabase'

export function authErrorMessage(error, action) {
  const code = String(error?.code || '').toLowerCase()
  const message = String(error?.message || '').toLowerCase()

  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Verify your email before signing in. You can request a new link from Sign Up.'
  }
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return 'Email or password is incorrect.'
  }
  if (code === 'weak_password' || message.includes('password should be at least')) {
    return 'Choose a password that meets the minimum length and security requirements.'
  }
  if (code === 'over_email_send_rate_limit') {
    return 'Too many emails were requested. Wait a while and try again.'
  }
  if (action === 'reset') {
    return 'We couldn’t complete that password request. The link may have expired; request a fresh one and try again.'
  }
  if (action === 'email' && (code === 'email_exists' || message.includes('already registered'))) {
    return 'That email address is already associated with an account.'
  }
  if (code === 'email_exists' || message.includes('already registered')) {
    return 'Could not create the account. If you already have an account, try logging in.'
  }
  if (action === 'email') {
    return 'Could not request the email change. Check the address and try again.'
  }
  if (action === 'password') {
    return 'Could not update your password. Check your current password and try again.'
  }
  return action === 'login'
    ? 'Could not sign in. Check your details and try again.'
    : 'Could not create the account. Check your details and try again.'
}

export async function signUp(email, password, metadata = {}, emailRedirectTo) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: metadata,
      ...(emailRedirectTo ? { emailRedirectTo } : {}),
    },
  })

  if (error) {
    throw error
  }

  return data
}

export async function resendSignupConfirmation(email, emailRedirectTo) {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo },
  })

  if (error) throw error
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (error) {
    throw error
  }

  return data
}

export async function signInWithGoogle(redirectTo) {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: redirectTo ? { redirectTo } : {},
  })

  if (error) throw error
  return data
}

export async function requestPasswordReset(email, redirectTo) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo,
  })

  if (error) throw error
}

export async function updatePassword(password, currentPassword) {
  const { data, error } = await supabase.auth.updateUser({
    password,
    ...(currentPassword ? { current_password: currentPassword } : {}),
  })
  if (error) throw error
  return data
}

export async function signOut() {
  const { error } = await supabase.auth.signOut({ scope: 'local' })

  if (error) {
    throw error
  }
}

export async function requestEmailChange(email, emailRedirectTo) {
  const { data, error } = await supabase.auth.updateUser(
    { email },
    { emailRedirectTo },
  )

  if (error) {
    throw new Error(authErrorMessage(error, 'email'))
  }
  return data
}

export async function getSession() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession()

  if (error) {
    throw error
  }

  return session
}
