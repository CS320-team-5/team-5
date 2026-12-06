// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { CreateCartPage } from './CreateCartPage';
import { createCart, joinCart } from '../services/cart';
import { createStore, getStores, StoreRequestError } from '../services/store';
import { getCartMatches, type CartMatch } from '../services/cartMatching';
import { searchPlaces } from '../services/locationSearch';

vi.mock('../services/cart', () => ({ createCart: vi.fn(), joinCart: vi.fn() }));
vi.mock('../services/cartMatching', () => ({ getCartMatches: vi.fn() }));
vi.mock('../services/locationSearch', () => ({ searchPlaces: vi.fn() }));
vi.mock('../services/store', () => ({
  createStore: vi.fn(),
  getStores: vi.fn(),
  StoreRequestError: class StoreRequestError extends Error { constructor(message: string, public status: number) { super(message); } },
}));
vi.mock('../components/Banner', () => ({ default: () => <div /> }));
vi.mock('../components/cart/MapPicker', () => ({
  MapPicker: ({ label, value, onChange }: { label: string; value: { latitude: number; longitude: number } | null; onChange: (value: { latitude: number; longitude: number } | null) => void }) => (
    <div data-testid={`${label}-picker`}>
      <button type="button" onClick={() => onChange({ latitude: 42.3732, longitude: -72.5199 })}>Choose {label}</button>
      <output data-testid={`${label}-coordinates`}>{value ? `${value.latitude.toFixed(6)},${value.longitude.toFixed(6)}` : 'none'}</output>
    </div>
  ),
}));

const stores = [
  { storeid: 10, enterprisename: 'North Market', storetype: 'groceries', address: '10 Main St', minimumorderamount: '30.00', latitude: null, longitude: null },
  { storeid: 11, enterprisename: 'South Market', storetype: 'groceries', address: '20 Main St', minimumorderamount: '45.00', latitude: null, longitude: null },
];
let originalGeolocation: PropertyDescriptor | undefined;

function Location() { return <output data-testid="location">{useLocation().pathname}</output>; }
function renderPage() {
  return render(<MemoryRouter initialEntries={['/create']}><Routes>
    <Route path="/create" element={<CreateCartPage />} />
    <Route path="/messages/:cartId" element={<Location />} />
  </Routes></MemoryRouter>);
}

async function selectStore(user: ReturnType<typeof userEvent.setup>, name: string) {
  const input = screen.getByLabelText(/Store or Restaurant/);
  await user.type(input, name);
  await user.click(await screen.findByRole('button', { name: new RegExp(name) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  vi.mocked(getStores).mockResolvedValue(stores as never);
  vi.mocked(createStore).mockResolvedValue({ ...stores[0], storeid: 12 } as never);
  vi.mocked(createCart).mockResolvedValue({ cartid: 99 } as never);
  vi.mocked(joinCart).mockResolvedValue({ cartid: 20 } as never);
  vi.mocked(getCartMatches).mockResolvedValue([]);
  vi.mocked(searchPlaces).mockResolvedValue([]);
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  if (originalGeolocation) Object.defineProperty(navigator, 'geolocation', originalGeolocation);
  else delete (navigator as Navigator & { geolocation?: Geolocation }).geolocation;
});

test('store selection autofills target; switching stores loads their defaults while allowing override', async () => {
  const user = userEvent.setup();
  renderPage();
  await selectStore(user, 'North Market');
  const minimum = screen.getByLabelText('Cart target minimum') as HTMLInputElement;
  expect(minimum.value).toBe('30.00');
  await user.clear(minimum);
  await user.type(minimum, '37.50');
  expect(Number(minimum.value)).toBe(37.5);
  await user.clear(screen.getByLabelText(/Store or Restaurant/));
  await user.type(screen.getByLabelText(/Store or Restaurant/), 'South');
  await user.click(await screen.findByRole('button', { name: /South Market/ }));
  expect(Number(minimum.value)).toBe(45);
});

test('coordinates are independent; editing address or pickup text clears only its associated pin', async () => {
  const user = userEvent.setup();
  renderPage();
  const storeSearch = screen.getByLabelText(/Store or Restaurant/);
  await user.type(storeSearch, 'Local Branch');
  await user.click(screen.getByRole('button', { name: 'Add a new store branch manually' }));
  const address = screen.getByLabelText(/Store branch address/);
  await user.type(address, '1 College Street');
  await user.click(screen.getByRole('button', { name: 'Choose Store branch map location' }));
  expect(screen.getByTestId('Store branch map location-coordinates').textContent).toContain('42.373200');
  await user.type(address, ' Suite 2');
  expect(screen.getByTestId('Store branch map location-coordinates').textContent).toBe('none');
  await user.click(screen.getByRole('button', { name: 'Choose Cart pickup map location' }));
  expect(screen.getByTestId('Cart pickup map location-coordinates').textContent).toContain('42.373200');
  await user.type(screen.getByLabelText(/Pickup Location \(Common Spot\)/), 'Campus center');
  expect(screen.getByTestId('Cart pickup map location-coordinates').textContent).toBe('none');
});

test('new store coordinates are submitted separately and its minimum autofills cart target', async () => {
  const user = userEvent.setup();
  vi.mocked(createStore).mockImplementation(async (values) => ({ ...values, storeid: 12 } as never));
  renderPage();
  await user.type(screen.getByLabelText(/Store or Restaurant/), 'New Branch');
  await user.click(screen.getByRole('button', { name: 'Add a new store branch manually' }));
  await user.type(screen.getByLabelText(/Store branch address/), '50 Main St');
  await user.click(screen.getByRole('button', { name: 'Choose Store branch map location' }));
  await user.type(screen.getByLabelText('Store delivery minimum ($)'), '25.00');
  await user.click(screen.getByRole('button', { name: 'Add this store branch' }));
  await waitFor(() => expect(createStore).toHaveBeenCalled());
  expect(createStore).toHaveBeenCalledWith(expect.objectContaining({ latitude: '42.373200', longitude: '-72.519900' }));
  expect((screen.getByLabelText('Cart target minimum') as HTMLInputElement).value).toBe('25.00');
});

test('refreshes and reuses a matching branch after the normalized unique-index conflict', async () => {
  const user = userEvent.setup();
  vi.mocked(createStore).mockRejectedValue(new StoreRequestError('A record with this unique value already exists', 409));
  renderPage();
  await user.type(screen.getByLabelText(/Store or Restaurant/), 'North Market');
  await user.click(screen.getByRole('button', { name: 'Add a new store branch manually' }));
  await user.type(screen.getByLabelText(/Store branch address/), '10 MAIN ST');
  await user.type(screen.getByLabelText('Store delivery minimum ($)'), '35.00');
  await user.click(screen.getByRole('button', { name: 'Add this store branch' }));
  expect(await screen.findByText('This branch already exists and has been selected.')).toBeTruthy();
  expect(getStores).toHaveBeenCalledTimes(2);
  expect(Number((screen.getByLabelText('Cart target minimum') as HTMLInputElement).value)).toBe(30);
});

test('geolocation success selects pickup coordinates; permission denial keeps manual entry available', async () => {
  const user = userEvent.setup();
  const getCurrentPosition = vi.fn((success: PositionCallback) => success({ coords: { latitude: 42.4, longitude: -72.6 } } as GeolocationPosition));
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
  const first = renderPage();
  await user.click(screen.getByRole('button', { name: 'Use my current location for pickup' }));
  expect(screen.getByTestId('Cart pickup map location-coordinates').textContent).toBe('42.400000,-72.600000');
  first.unmount();
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: vi.fn((_success: PositionCallback, error: PositionErrorCallback) => error({ code: 1, message: 'denied' } as GeolocationPositionError)) } });
  renderPage();
  const pickup = screen.getByLabelText(/Pickup Location \(Common Spot\)/);
  await user.type(pickup, 'Library steps');
  await user.click(screen.getByRole('button', { name: 'Use my current location for pickup' }));
  expect((await screen.findByRole('alert')).textContent).toContain('permission was denied');
  expect((pickup as HTMLInputElement).value).toBe('Library steps');
});

test('ignores a late geolocation result after the pickup label changes', async () => {
  const user = userEvent.setup();
  let onSuccess!: PositionCallback;
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: vi.fn((success: PositionCallback) => { onSuccess = success; }) },
  });
  renderPage();
  await user.click(screen.getByRole('button', { name: 'Use my current location for pickup' }));
  const pickup = screen.getByLabelText(/Pickup Location \(Common Spot\)/);
  await user.type(pickup, 'Different pickup');
  act(() => onSuccess({ coords: { latitude: 42.4, longitude: -72.6 } } as GeolocationPosition));
  expect(screen.getByTestId('Cart pickup map location-coordinates').textContent).toBe('none');
});

test('prevents duplicate cart submissions and navigates to its conversation after success', async () => {
  const user = userEvent.setup();
  let resolveCreate!: (value: { cartid: number }) => void;
  vi.mocked(createCart).mockImplementation(() => new Promise((resolve) => { resolveCreate = resolve; }) as never);
  renderPage();
  await selectStore(user, 'North Market');
  await user.type(screen.getByLabelText('What you plan to contribute'), '10.00');
  await user.type(screen.getByLabelText(/Pickup Location/), 'Campus Center');
  fireEvent.change(screen.getByLabelText(/Deadline/), { target: { value: '2099-12-31T23:59' } });
  const form = document.getElementById('cart-form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(createCart).toHaveBeenCalledTimes(1));
  resolveCreate({ cartid: 99 });
  expect((await screen.findByTestId('location')).textContent).toBe('/messages/99');
});

test('place search selection fills a new branch address and map coordinates', async () => {
  const user = userEvent.setup();
  vi.mocked(searchPlaces).mockResolvedValue([{
    id: 'osm-1', name: 'North Market', address: '10 Main St, Amherst, MA', label: 'North Market — 10 Main St, Amherst, MA',
    latitude: 42.37, longitude: -72.52, category: 'supermarket',
  }]);
  renderPage();
  const storeSearch = screen.getByLabelText('1. Store or Restaurant');
  await user.type(storeSearch, 'North Market');
  await user.click(await screen.findByRole('option', { name: /North Market/ }));
  expect((screen.getByLabelText('Store branch address (optional for online stores)') as HTMLInputElement).value).toBe('10 Main St, Amherst, MA');
  expect(screen.getByTestId('Store branch map location-coordinates').textContent).toContain('42.370000');
  expect((screen.getByLabelText('Store category') as HTMLSelectElement).value).toBe('groceries');
});

test('place search reuses a saved branch when common address spellings differ', async () => {
  const user = userEvent.setup();
  vi.mocked(getStores).mockResolvedValue([{
    storeid: 21, enterprisename: 'Target', storetype: 'groceries', address: '367 Russell St, Hadley, MA',
    minimumorderamount: '50.00', latitude: '42.36', longitude: '-72.55',
  }] as never);
  vi.mocked(searchPlaces).mockResolvedValue([{
    id: 'osm-target', name: 'Target',
    address: '367 Russell Street, Hadley, Massachusetts, 01035, United States',
    label: 'Target — 367 Russell Street, Hadley, Massachusetts', latitude: 42.36, longitude: -72.55,
  }]);
  renderPage();
  await user.type(screen.getByLabelText('1. Store or Restaurant'), 'Target');
  await user.click(await screen.findByRole('option', { name: /Target/ }));
  expect(await screen.findByText('We found this branch in CoCart and selected it.')).toBeTruthy();
  expect((screen.getByLabelText('Cart target minimum') as HTMLInputElement).value).toBe('50.00');
  expect(screen.queryByRole('button', { name: 'Add this store branch' })).toBeNull();
});

test('pickup place selection fills its label and coordinates; editing its text clears the pin', async () => {
  const user = userEvent.setup();
  vi.mocked(searchPlaces).mockResolvedValue([{
    id: 'osm-2', name: 'Campus Center', address: '1 Campus Center Way, Amherst, MA', label: 'Campus Center — 1 Campus Center Way, Amherst, MA',
    latitude: 42.39, longitude: -72.53,
  }]);
  renderPage();
  const pickup = screen.getByLabelText('3. Pickup Location (Common Spot)');
  await user.type(pickup, 'Campus Center');
  await user.click(await screen.findByRole('option', { name: /Campus Center/ }));
  expect((pickup as HTMLInputElement).value).toContain('Campus Center');
  expect(screen.getByTestId('Cart pickup map location-coordinates').textContent).toContain('42.390000');
  await user.type(pickup, ' entrance');
  expect(screen.getByTestId('Cart pickup map location-coordinates').textContent).toBe('none');
});

test('offers a matching cart before creation and joins it using the planned contribution', async () => {
  const user = userEvent.setup();
  vi.mocked(getCartMatches).mockResolvedValue([{
    cartid: 55, storeid: 10, store_name: 'North Market', location: 'Campus Center', deadline: '2099-12-31T23:59:00Z',
    minimumamount: '30.00', currentamount: '12.00', membership: null, match_reasons: ['Same store', 'Pickup nearby'],
  }]);
  renderPage();
  await selectStore(user, 'North Market');
  await user.type(screen.getByLabelText('What you plan to contribute'), '8.00');
  await user.type(screen.getByLabelText('3. Pickup Location (Common Spot)'), 'Campus Center');
  fireEvent.change(screen.getByLabelText(/Deadline/), { target: { value: '2099-12-31T23:59' } });
  await user.click(screen.getByRole('button', { name: 'Check for matching carts' }));
  expect(await screen.findByRole('heading', { name: 'Join an existing cart?' })).toBeTruthy();
  expect(createCart).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Join this cart' }));
  expect(joinCart).toHaveBeenCalledWith(55, '8');
  expect((await screen.findByTestId('location')).textContent).toBe('/messages/55');
});

test('can continue creating after reviewing a matching cart', async () => {
  const user = userEvent.setup();
  vi.mocked(getCartMatches).mockResolvedValue([{
    cartid: 56, storeid: 10, location: 'Nearby', deadline: '2099-12-31T23:59:00Z', minimumamount: '30.00', currentamount: '12.00', match_reasons: [],
  }]);
  renderPage();
  await selectStore(user, 'North Market');
  await user.type(screen.getByLabelText('What you plan to contribute'), '8.00');
  await user.type(screen.getByLabelText('3. Pickup Location (Common Spot)'), 'Campus Center');
  fireEvent.change(screen.getByLabelText(/Deadline/), { target: { value: '2099-12-31T23:59' } });
  await user.click(screen.getByRole('button', { name: 'Check for matching carts' }));
  await user.click(await screen.findByRole('button', { name: 'Continue creating my cart' }));
  expect(createCart).toHaveBeenCalledTimes(1);
  expect((await screen.findByTestId('location')).textContent).toBe('/messages/99');
});

test('discards a match response when pickup details change while the lookup is pending', async () => {
  const user = userEvent.setup();
  let resolveMatches!: (matches: CartMatch[]) => void;
  vi.mocked(getCartMatches).mockImplementation(() => new Promise((resolve) => { resolveMatches = resolve; }));
  renderPage();
  await selectStore(user, 'North Market');
  await user.type(screen.getByLabelText('What you plan to contribute'), '8.00');
  const pickup = screen.getByLabelText('3. Pickup Location (Common Spot)');
  await user.type(pickup, 'Campus Center');
  fireEvent.change(screen.getByLabelText(/Deadline/), { target: { value: '2099-12-31T23:59' } });
  fireEvent.submit(document.getElementById('cart-form')!);
  await user.type(pickup, ' entrance');
  resolveMatches([{
    cartid: 58, storeid: 10, location: 'Other', deadline: '2099-12-31T23:59:00Z', minimumamount: '30.00', currentamount: '12.00', match_reasons: [],
  }]);
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Join an existing cart?' })).toBeNull());
  expect(createCart).not.toHaveBeenCalled();
});

test('allows validated cart creation when matching lookup is unavailable', async () => {
  const user = userEvent.setup();
  vi.mocked(getCartMatches).mockRejectedValue(new Error('Matching is temporarily unavailable.'));
  renderPage();
  await selectStore(user, 'North Market');
  await user.type(screen.getByLabelText('What you plan to contribute'), '8.00');
  await user.type(screen.getByLabelText('3. Pickup Location (Common Spot)'), 'Campus Center');
  fireEvent.change(screen.getByLabelText(/Deadline/), { target: { value: '2099-12-31T23:59' } });
  await user.click(screen.getByRole('button', { name: 'Check for matching carts' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Matching is temporarily unavailable.');
  await user.click(screen.getByRole('button', { name: 'Continue without matching' }));
  expect(createCart).toHaveBeenCalledTimes(1);
  expect((await screen.findByTestId('location')).textContent).toBe('/messages/99');
});
