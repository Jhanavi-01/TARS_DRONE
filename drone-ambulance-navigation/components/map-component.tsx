'use client'

import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet-routing-machine'
import 'leaflet-routing-machine/dist/leaflet-routing-machine.css'

// Fix for default marker icons in Leaflet
delete (L.Icon.Default.prototype as any)._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
})

interface Hospital {
  id: string
  name: string
  position: [number, number]
  distance: number
  eta: number
  traffic: 'low' | 'medium' | 'high'
}

interface MapComponentProps {
  ambulancePosition: [number, number]
  dronePosition: [number, number] | null
  hospitals: Hospital[]
  selectedHospital: Hospital | null
  isDroneDeployed: boolean
  onRouteCalculated: (coordinates: [number, number][]) => void
  isDroneHovering: boolean
}

export default function MapComponent({
  ambulancePosition,
  dronePosition,
  hospitals,
  selectedHospital,
  isDroneDeployed,
  onRouteCalculated,
  isDroneHovering,
}: MapComponentProps) {
  const mapRef = useRef<L.Map | null>(null)
  const ambulanceMarkerRef = useRef<L.Marker | null>(null)
  const droneMarkerRef = useRef<L.Marker | null>(null)
  const hospitalMarkersRef = useRef<L.Marker[]>([])
  const routingControlRef = useRef<any>(null)
  const droneRouteRef = useRef<L.Polyline | null>(null)

  // Initialize map
  useEffect(() => {
    if (!mapRef.current) {
      mapRef.current = L.map('map').setView(ambulancePosition, 13)

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(mapRef.current)
    }

    return () => {
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
      }
    }
  }, [])

  // Update ambulance marker
  useEffect(() => {
    if (!mapRef.current) return

    const ambulanceIcon = L.divIcon({
      html: `
        <div style="position: relative; width: 40px; height: 40px;">
          <div style="
            width: 40px;
            height: 40px;
            background: #ef4444;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 2px 8px rgba(239, 68, 68, 0.4);
            border: 3px solid white;
          ">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="white">
              <path d="M4 16v-4h3l4-4V4l2 2 2-2v4l4 4h3v4h-3l-4 4v4l-2-2-2 2v-4l-4-4H4z"/>
            </svg>
          </div>
          <div style="
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: 60px;
            height: 60px;
            background: rgba(239, 68, 68, 0.2);
            border-radius: 50%;
            animation: pulse 2s ease-in-out infinite;
          "></div>
        </div>
        <style>
          @keyframes pulse {
            0%, 100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
            50% { transform: translate(-50%, -50%) scale(1.2); opacity: 0.5; }
          }
        </style>
      `,
      className: '',
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    })

    if (ambulanceMarkerRef.current) {
      ambulanceMarkerRef.current.setLatLng(ambulancePosition)
    } else {
      ambulanceMarkerRef.current = L.marker(ambulancePosition, { icon: ambulanceIcon })
        .addTo(mapRef.current)
        .bindPopup('<b>Ambulance</b><br>Current Location')
    }
  }, [ambulancePosition])

  // Update drone marker
  useEffect(() => {
    if (!mapRef.current) return

    if (dronePosition && isDroneDeployed) {
      const droneColor = isDroneHovering ? '#f59e0b' : '#3b82f6'
      const droneAnimation = isDroneHovering ? 'pulse 2s ease-in-out infinite' : 'rotate 3s linear infinite'
      
      const droneIcon = L.divIcon({
        html: `
          <div style="position: relative; width: 36px; height: 36px;">
            <div style="
              width: 36px;
              height: 36px;
              background: ${droneColor};
              border-radius: 50%;
              display: flex;
              align-items: center;
              justify-content: center;
              box-shadow: 0 2px 8px rgba(59, 130, 246, 0.4);
              border: 3px solid white;
              animation: ${droneAnimation};
            ">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="white">
                <path d="M12 2L15 8L21 9L16 14L17 20L12 17L7 20L8 14L3 9L9 8L12 2Z"/>
              </svg>
            </div>
          </div>
          <style>
            @keyframes rotate {
              from { transform: rotate(0deg); }
              to { transform: rotate(360deg); }
            }
            @keyframes pulse {
              0%, 100% { transform: scale(1); opacity: 1; }
              50% { transform: scale(1.1); opacity: 0.8; }
            }
          </style>
        `,
        className: '',
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      })

      if (droneMarkerRef.current) {
        droneMarkerRef.current.setLatLng(dronePosition).setIcon(droneIcon)
      } else {
        droneMarkerRef.current = L.marker(dronePosition, { icon: droneIcon })
          .addTo(mapRef.current)
          .bindPopup(`<b>Drone</b><br>${isDroneHovering ? 'Hovering - Low Battery' : 'Active Clearing Route'}`)
      }

      // Update popup if hovering state changes
      if (droneMarkerRef.current) {
        droneMarkerRef.current.setPopupContent(`<b>Drone</b><br>${isDroneHovering ? 'Hovering - Low Battery' : 'Active Clearing Route'}`)
      }

      // Draw drone route line
      if (droneRouteRef.current) {
        mapRef.current.removeLayer(droneRouteRef.current)
      }
      droneRouteRef.current = L.polyline([ambulancePosition, dronePosition], {
        color: droneColor,
        weight: 2,
        opacity: 0.6,
        dashArray: '5, 10',
      }).addTo(mapRef.current)
    } else {
      if (droneMarkerRef.current) {
        mapRef.current.removeLayer(droneMarkerRef.current)
        droneMarkerRef.current = null
      }
      if (droneRouteRef.current) {
        mapRef.current.removeLayer(droneRouteRef.current)
        droneRouteRef.current = null
      }
    }
  }, [dronePosition, isDroneDeployed, ambulancePosition, isDroneHovering])

  // Update hospital markers
  useEffect(() => {
    if (!mapRef.current) return

    // Clear existing hospital markers
    hospitalMarkersRef.current.forEach((marker) => {
      mapRef.current?.removeLayer(marker)
    })
    hospitalMarkersRef.current = []

    // Add hospital markers
    hospitals.forEach((hospital) => {
      const isSelected = selectedHospital?.id === hospital.id
      
      const hospitalIcon = L.divIcon({
        html: `
          <div style="
            width: 32px;
            height: 32px;
            background: ${isSelected ? '#10b981' : '#6b7280'};
            border-radius: 8px;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3);
            border: 2px solid white;
            ${isSelected ? 'transform: scale(1.2);' : ''}
          ">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="white">
              <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-1 11h-4v4h-4v-4H6v-4h4V6h4v4h4v4z"/>
            </svg>
          </div>
        `,
        className: '',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      })

      const marker = L.marker(hospital.position, { icon: hospitalIcon })
        .addTo(mapRef.current!)
        .bindPopup(`
          <div style="min-width: 150px;">
            <b>${hospital.name}</b><br>
            Distance: ${hospital.distance} km<br>
            ETA: ${hospital.eta} min<br>
            Traffic: <span style="color: ${
              hospital.traffic === 'low' ? '#10b981' : hospital.traffic === 'medium' ? '#f59e0b' : '#ef4444'
            }; font-weight: bold;">${hospital.traffic.toUpperCase()}</span>
          </div>
        `)

      hospitalMarkersRef.current.push(marker)
    })
  }, [hospitals, selectedHospital])

  // Update routing
  useEffect(() => {
    if (!mapRef.current) return

    // Remove existing routing control
    if (routingControlRef.current) {
      mapRef.current.removeControl(routingControlRef.current)
      routingControlRef.current = null
    }

    // Add routing if hospital is selected
    if (selectedHospital) {
      try {
        routingControlRef.current = (L as any).Routing.control({
          waypoints: [
            L.latLng(ambulancePosition[0], ambulancePosition[1]),
            L.latLng(selectedHospital.position[0], selectedHospital.position[1]),
          ],
          routeWhileDragging: false,
          addWaypoints: false,
          draggableWaypoints: false,
          fitSelectedRoutes: false,
          showAlternatives: true,
          lineOptions: {
            styles: [
              { color: '#10b981', opacity: 0.8, weight: 6 },
              { color: '#34d399', opacity: 0.5, weight: 8 },
            ],
            extendToWaypoints: true,
            missingRouteTolerance: 0,
          },
          altLineOptions: {
            styles: [{ color: '#6b7280', opacity: 0.4, weight: 4 }],
            extendToWaypoints: true,
            missingRouteTolerance: 0,
          },
          createMarker: () => null, // Don't create default markers
        }).addTo(mapRef.current!)

        // Extract route coordinates
        routingControlRef.current.on('routesfound', (e: any) => {
          const routes = e.routes
          if (routes && routes.length > 0) {
            const coordinates = routes[0].coordinates.map((coord: any) => [coord.lat, coord.lng] as [number, number])
            onRouteCalculated(coordinates)
          }
        })
      } catch (error) {
        console.error('Routing error:', error)
      }
    }
  }, [selectedHospital, ambulancePosition, onRouteCalculated])

  return <div id="map" className="h-[600px] rounded-lg" />
}
