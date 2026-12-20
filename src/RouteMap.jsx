import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
})

export default function RouteMap({
  origin,
  destination,
  bestRoute,
  startCoords,
  endCoords,
  routeCoords,
  distanceKm,
}) {
  const mapRef = useRef(null)
  const mapInstance = useRef(null)

  useEffect(() => {
    if (!mapRef.current || !startCoords || !endCoords) return

    if (mapInstance.current) {
      mapInstance.current.remove()
    }

    const map = L.map(mapRef.current).setView(startCoords, 12)
    mapInstance.current = map

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)

    L.marker(startCoords).addTo(map).bindPopup(`<b>Start:</b> ${origin}`).openPopup()
    L.marker(endCoords).addTo(map).bindPopup(`<b>Destination:</b> ${destination}`)

    const lineColor =
      bestRoute.id === 'car'
        ? '#dc2626'
        : bestRoute.id === 'bike'
        ? '#f59e0b'
        : '#059669'

    const path = routeCoords && routeCoords.length > 1 ? routeCoords : [startCoords, endCoords]

    const polyline = L.polyline(path, {
      color: lineColor,
      weight: 5,
      dashArray: bestRoute.id === 'metro' ? '8, 8' : null,
    }).addTo(map)

    map.fitBounds(polyline.getBounds(), { padding: [30, 30] })

    return () => {
      if (mapInstance.current) {
        mapInstance.current.remove()
        mapInstance.current = null
      }
    }
  }, [origin, destination, bestRoute, startCoords, endCoords, routeCoords])

  if (!startCoords || !endCoords) return null

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="font-bold text-slate-900">
          🗺️ Live Route Map {distanceKm ? `(${distanceKm} km)` : ''}
        </h3>
        <span className="text-xs font-semibold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full">
          {bestRoute.icon} {bestRoute.name}
        </span>
      </div>
      <div ref={mapRef} className="h-72 w-full rounded-xl z-0" />
    </div>
  )
}