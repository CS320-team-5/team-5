import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test, expect } from 'vitest';
import { CartList } from './CartList';
import { type CartDetails } from '../../types/cart';
import { MemoryRouter } from 'react-router';

const carts: CartDetails[] = [
  {
    id: 'alex-cart',
    owner: "Alex M.",
    timeLeft: 15,
    store: "Local Grocery Mart",
    pickupLocation: "Building 4 Mailroom",
    openSpots: 2,
    threshold: 50,
    curr: 34,
    participantCount: 3,
    deadline: '2027-01-01T18:00:00Z',
    status: 'Active',
  },
  {
    id: 'kevin-cart',
    owner: "Kevin C.",
    timeLeft: 8,
    store: "Campus Boba House",
    pickupLocation: "Building Lobby Rack",
    openSpots: 1,
    threshold: 30,
    curr: 28,
    participantCount: 1,
    deadline: '2027-01-02T18:00:00Z',
    status: 'Active',
  }
];

test('renders store, pickup, owner, and actual participant information without fake capacity', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CartList, { cartList: carts, onJoined: () => {} })));

  for (const cart of carts) {
    expect(html).toContain(cart.owner);
    expect(html).toContain(cart.store);
    expect(html).toContain(cart.pickupLocation);
  }
  expect(html).toContain('3 participants');
  expect(html).toContain('1 participant');
  expect(html).not.toContain('spots open');
  expect(html).not.toContain('spot open');
});
test('shows different progress for carts with different totals', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CartList, { cartList: carts, onJoined: () => {} })));

  expect([...html.matchAll(/aria-valuenow="(\d+)"/g)].map(match => match[1])).toEqual(['68', '93']);
  expect(html).toContain('width:68%');
  expect(html).toContain('width:93%');
  expect(html).toContain('$16.00 to go');
  expect(html).toContain('$2.00 to go');
});

test('caps fully funded carts at 100 percent and shows no negative amount needed', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CartList, {
    cartList: [{ ...carts[0], curr: 60 }],
    onJoined: () => {},
  })));

  expect(html).toContain('aria-valuenow="100"');
  expect(html).toContain('width:100%');
  expect(html).toContain('Minimum reached');
});

test('renders no cart cards when the cart list is empty', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CartList, { cartList: [], onJoined: () => {} })));
  expect(html).toContain('browse-cart-grid');
  expect(html).not.toContain('cart-cell');
});
