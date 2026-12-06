// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import PublicProfilePage from './PublicProfilePage'
import { useAuth } from '../auth/AuthContext'
import { getCurrentUser } from '../services/user'
import {
  createReview,
  deleteReview,
  getPublicProfile,
  getReviewsForUser,
  updateReview,
} from '../services/review'

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../services/user', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../services/review', () => ({
  createReview: vi.fn(),
  deleteReview: vi.fn(),
  getPublicProfile: vi.fn(),
  getReviewsForUser: vi.fn(),
  updateReview: vi.fn(),
}))

const stamp = '2026-12-05T12:00:00Z'
const profile = { userid: 8, name: 'Taylor', email: 'private@example.com', location: 'Private address' }
const review = {
  reviewid: 21,
  targetuserid: 8,
  authoruserid: 7,
  rating: 4,
  commentbody: 'A thoughtful neighbor.',
  created_at: stamp,
  updated_at: stamp,
}

function renderProfile(userId = 8) {
  return render(
    <MemoryRouter initialEntries={[`/users/${userId}`]}>
      <Routes><Route path="/users/:userId" element={<PublicProfilePage />} /></Routes>
    </MemoryRouter>,
  )
}

function LoginLocationProbe() {
  const location = useLocation()
  return <p>Return path: {location.state?.from?.pathname || 'none'}</p>
}

beforeEach(() => {
  vi.resetAllMocks()
  useAuth.mockReturnValue({ session: null, status: 'ready' })
  getCurrentUser.mockResolvedValue({ userid: 7, name: 'Reviewer', location: 'Private' })
  getPublicProfile.mockResolvedValue(profile)
  getReviewsForUser.mockResolvedValue([review])
  createReview.mockResolvedValue({ ...review, reviewid: 22, rating: 5 })
  updateReview.mockResolvedValue({ ...review, rating: 3 })
  deleteReview.mockResolvedValue(undefined)
})
afterEach(cleanup)

test('shows public reviews and aggregate rating without exposing private profile fields', async () => {
  renderProfile()
  expect(await screen.findByRole('heading', { name: 'Taylor' })).toBeTruthy()
  expect(screen.getByText('4.0 out of 5 · 1 review')).toBeTruthy()
  expect(screen.getByText('A thoughtful neighbor.')).toBeTruthy()
  expect(screen.queryByText('private@example.com')).toBeNull()
  expect(screen.queryByText('Private address')).toBeNull()
  expect(getReviewsForUser).toHaveBeenCalledWith(8, expect.any(AbortSignal))
  expect(getPublicProfile).toHaveBeenCalledWith(8, expect.any(AbortSignal))
})

test('signed-in user can submit a review of another user', async () => {
  useAuth.mockReturnValue({ session: { access_token: 'token' }, status: 'ready' })
  getReviewsForUser.mockResolvedValue([])
  const user = userEvent.setup()
  renderProfile()
  await screen.findByRole('heading', { name: 'Taylor' })
  await user.selectOptions(screen.getByLabelText('Rating'), '3')
  await user.type(screen.getByLabelText(/Comment/), 'Helpful')
  expect(screen.getByText('7/300')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Submit review' }))

  await waitFor(() => expect(createReview).toHaveBeenCalledWith('token', {
    targetuserid: 8, rating: 3, commentbody: 'Helpful',
  }))
  expect(await screen.findByText('Your review was added.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Edit review' })).toBeTruthy()
})

test('only the signed-in author sees edit and delete controls', async () => {
  useAuth.mockReturnValue({ session: { access_token: 'token' }, status: 'ready' })
  const user = userEvent.setup()
  renderProfile()
  await screen.findByRole('button', { name: 'Edit review' })
  await user.click(screen.getByRole('button', { name: 'Edit review' }))
  await user.selectOptions(screen.getByLabelText('Rating'), '3')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(updateReview).toHaveBeenCalledWith('token', 21, {
    rating: 3, commentbody: 'A thoughtful neighbor.',
  }))
  expect(await screen.findByText('Your review was updated.')).toBeTruthy()
})

test('guest review prompt links to sign-in and returns to this profile', async () => {
  render(
    <MemoryRouter initialEntries={['/users/8']}>
      <Routes>
        <Route path="/users/:userId" element={<PublicProfilePage />} />
        <Route path="/login" element={<LoginLocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
  const user = userEvent.setup()
  const signIn = await screen.findByRole('link', { name: 'Sign in to leave a review' })
  expect(signIn.getAttribute('href')).toBe('/login')
  await user.click(signIn)
  expect(await screen.findByText('Return path: /users/8')).toBeTruthy()
})

test('shows reviewer display names from public profiles', async () => {
  getPublicProfile.mockImplementation((id) => Promise.resolve({
    userid: id,
    name: id === 7 ? 'Jordan Reviewer' : 'Taylor',
  }))
  renderProfile()
  const reviewer = await screen.findByRole('link', { name: 'Jordan Reviewer' })
  expect(reviewer.getAttribute('href')).toBe('/users/7')
})

test('explains reviewer lookup failures while preserving review content', async () => {
  getPublicProfile.mockImplementation((id) => id === 7
    ? Promise.reject(new Error('Unavailable'))
    : Promise.resolve(profile))
  renderProfile()
  expect(await screen.findByText(/Some reviewer names could not be loaded/)).toBeTruthy()
  expect(screen.getByText('A thoughtful neighbor.')).toBeTruthy()
  expect(screen.getByText('Community member #7')).toBeTruthy()
})

test('shows a recoverable error when creating a review fails', async () => {
  useAuth.mockReturnValue({ session: { access_token: 'token' }, status: 'ready' })
  getReviewsForUser.mockResolvedValue([])
  createReview.mockRejectedValue(new Error('Review already exists'))
  const user = userEvent.setup()
  renderProfile()
  await user.click(await screen.findByRole('button', { name: 'Submit review' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Review already exists')
  expect(screen.getByRole('button', { name: 'Submit review' }).disabled).toBe(false)
})

test('signed-in profile owner is not offered a self-review form', async () => {
  useAuth.mockReturnValue({ session: { access_token: 'token' }, status: 'ready' })
  getCurrentUser.mockResolvedValue({ userid: 8, name: 'Taylor' })
  renderProfile()
  await screen.findByRole('heading', { name: 'Taylor' })
  expect(screen.queryByRole('heading', { name: 'Write a review' })).toBeNull()
  expect(screen.getByText(/review other community members/)).toBeTruthy()
})

test('review deletion removes own review from the page', async () => {
  useAuth.mockReturnValue({ session: { access_token: 'token' }, status: 'ready' })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const user = userEvent.setup()
  renderProfile()
  await user.click(await screen.findByRole('button', { name: 'Delete review' }))
  await waitFor(() => expect(deleteReview).toHaveBeenCalledWith('token', 21))
  expect(await screen.findByText('This user has not received a review yet.')).toBeTruthy()
})

test('deleting a review can be canceled without calling the API', async () => {
  useAuth.mockReturnValue({ session: { access_token: 'token' }, status: 'ready' })
  vi.spyOn(window, 'confirm').mockReturnValue(false)
  const user = userEvent.setup()
  renderProfile()
  await user.click(await screen.findByRole('button', { name: 'Delete review' }))
  expect(deleteReview).not.toHaveBeenCalled()
  expect(screen.getByText('A thoughtful neighbor.')).toBeTruthy()
})

test('shows a recoverable error when deleting a review fails', async () => {
  useAuth.mockReturnValue({ session: { access_token: 'token' }, status: 'ready' })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  deleteReview.mockRejectedValue(new Error('Delete failed'))
  const user = userEvent.setup()
  renderProfile()
  await user.click(await screen.findByRole('button', { name: 'Delete review' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Delete failed')
  expect(screen.getByText('A thoughtful neighbor.')).toBeTruthy()
})

test('renders empty review state and zero average when there are no reviews', async () => {
  getReviewsForUser.mockResolvedValue([])
  renderProfile()
  expect(await screen.findByText('No reviews yet')).toBeTruthy()
  expect(screen.getByText('This user has not received a review yet.')).toBeTruthy()
})

test('shows a recoverable profile load error', async () => {
  getPublicProfile.mockRejectedValue(new Error('Profile unavailable'))
  renderProfile()
  expect((await screen.findByRole('alert')).textContent).toContain('Profile unavailable')
})
