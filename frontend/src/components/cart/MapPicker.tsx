import { useEffect, useMemo } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../../styles/map-picker.css';

export type Coordinates = { latitude: number; longitude: number };

type MapPickerProps = {
  value: Coordinates | null;
  onChange: (coordinates: Coordinates | null) => void;
  label: string;
  editable?: boolean;
};

const AMHERST_CENTER: [number, number] = [42.3732, -72.5199];

function SelectOnMap({ onSelect }: { onSelect: (coordinates: Coordinates) => void }) {
  useMapEvents({
    click(event) {
      onSelect({
        latitude: Number(event.latlng.lat.toFixed(6)),
        longitude: Number(event.latlng.lng.toFixed(6)),
      });
    },
  });
  return null;
}

function CenterOnSelection({ value }: { value: Coordinates | null }) {
  const map = useMap();
  useEffect(() => {
    if (value) map.setView([value.latitude, value.longitude], Math.max(map.getZoom(), 15), { animate: false });
  }, [map, value, value?.latitude, value?.longitude]);
  return null;
}

export function MapPicker({ value, onChange, label, editable = true }: MapPickerProps) {
  const markerIcon = useMemo(() => L.divIcon({
    className: 'map-picker-marker',
    html: '<span aria-hidden="true"></span>',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  }), []);

  const select = (coordinates: Coordinates) => onChange({
    latitude: Number(coordinates.latitude.toFixed(6)),
    longitude: Number(coordinates.longitude.toFixed(6)),
  });

  return (
    <section className="map-picker" aria-label={label}>
      <div className="map-picker-heading">
        <span>{label}</span>
        {editable && <button type="button" onClick={() => onChange(null)} disabled={!value}>Clear pin</button>}
      </div>
      <MapContainer center={value ? [value.latitude, value.longitude] : AMHERST_CENTER} zoom={value ? 15 : 12} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <CenterOnSelection value={value} />
        {editable && <SelectOnMap onSelect={select} />}
        {value && (
          <Marker
            position={[value.latitude, value.longitude]}
            icon={markerIcon}
            draggable={editable}
            eventHandlers={editable ? {
              dragend: (event) => {
                const position = event.target.getLatLng();
                select({ latitude: position.lat, longitude: position.lng });
              },
            } : undefined}
          />
        )}
      </MapContainer>
      <p className="map-picker-help">{editable ? 'Pan and zoom, then click to place or move the pin.' : 'Saved branch location.'}</p>
      {value && <output>{value.latitude.toFixed(6)}, {value.longitude.toFixed(6)}</output>}
    </section>
  );
}

export default MapPicker;
