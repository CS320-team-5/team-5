// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { MapPicker } from './MapPicker';

const mapMock = vi.hoisted(() => ({ handlers: null as null | { click: (event: { latlng: { lat: number; lng: number } }) => void } }));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="map">{children}</div>,
  TileLayer: (props: { attribution: string; url: string }) => <div data-testid="tile-layer" data-attribution={props.attribution} data-url={props.url} />,
  Marker: ({ position, eventHandlers }: { position: [number, number]; eventHandlers: { dragend: (event: { target: { getLatLng: () => { lat: number; lng: number } } }) => void } }) => (
    <button type="button" data-testid="map-marker" onClick={() => eventHandlers.dragend({ target: { getLatLng: () => ({ lat: position[0] + .0000006, lng: position[1] + .0000006 }) } })}>Map pin</button>
  ),
  useMap: () => ({ setView: vi.fn(), getZoom: () => 12 }),
  useMapEvents: (handlers: typeof mapMock.handlers) => { mapMock.handlers = handlers; return null; },
}));

afterEach(() => { cleanup(); mapMock.handlers = null; });

test('selects a clicked map coordinate rounded to six decimals and shows OSM attribution', () => {
  const onChange = vi.fn();
  render(<MapPicker label="Pickup map" value={null} onChange={onChange} />);
  expect(screen.getByTestId('tile-layer').getAttribute('data-attribution')).toContain('OpenStreetMap');
  expect(screen.getByTestId('tile-layer').getAttribute('data-url')).toContain('tile.openstreetmap.org');
  act(() => mapMock.handlers?.click({ latlng: { lat: 42.12345678, lng: -72.98765432 } }));
  expect(onChange).toHaveBeenCalledWith({ latitude: 42.123457, longitude: -72.987654 });
});

test('clears a selected pin and rounds a dragged pin', () => {
  const onChange = vi.fn();
  const coords = { latitude: 42.1, longitude: -72.5 };
  const { rerender } = render(<MapPicker label="Store map" value={coords} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear pin' }));
  expect(onChange).toHaveBeenCalledWith(null);
  fireEvent.click(screen.getByTestId('map-marker'));
  expect(onChange).toHaveBeenLastCalledWith({ latitude: 42.100001, longitude: -72.499999 });
  rerender(<MapPicker label="Store map" value={null} onChange={onChange} />);
  expect((screen.getByRole('button', { name: 'Clear pin' }) as HTMLButtonElement).disabled).toBe(true);
});
