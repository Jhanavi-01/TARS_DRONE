'use client'

import { useState, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Battery, MapPin, Radio, Navigation, Plane, AlertTriangle, CheckCircle2 } from 'lucide-react'
import dynamic from 'next/dynamic'

// Dynamic import to avoid SSR issues with Leaflet
const MapComponent = dynamic(() => import('@/components/map-component'), {
  ssr: false,
  loading: () => (
    <div className="h-[600px] bg-muted rounded-lg flex items-center justify-center">
      <p className="text-muted-foreground">Loading map...</p>
    </div>
  ),
})

interface DroneStatus {
  isDeployed: boolean
  batteryLevel: number
  rangeFromAmbulance: number
  altitude: number
  speed: number
  position: [number, number] | null
  isHovering: boolean
  routeCoordinates: [number, number][]
  currentRouteIndex: number
  hasReachedHospital: boolean
  isWaitingAtIntersection: boolean
}

interface Hospital {
  id: string
  name: string
  position: [number, number]
  distance: number
  eta: number
  traffic: 'low' | 'medium' | 'high'
}

export default function DroneDashboard() {
  const [ambulancePosition, setAmbulancePosition] = useState<[number, number]>([12.9716, 77.5946]) // Bangalore, India default
  const [selectedHospital, setSelectedHospital] = useState<Hospital | null>(null)
  const [navigationComplete, setNavigationComplete] = useState(false)
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([])
  const [ambulanceReachedHospital, setAmbulanceReachedHospital] = useState(false)
  const [droneStatus, setDroneStatus] = useState<DroneStatus>({
    isDeployed: false,
    batteryLevel: 100,
    rangeFromAmbulance: 0,
    altitude: 0,
    speed: 0,
    position: null,
    isHovering: false,
    routeCoordinates: [],
    currentRouteIndex: 0,
    hasReachedHospital: false,
    isWaitingAtIntersection: false,
  })

  const [hospitals, setHospitals] = useState<Hospital[]>([
    {
      id: '1',
      name: 'Manipal Hospital',
      position: [12.9850, 77.6064],
      distance: 4.2,
      eta: 12,
      traffic: 'medium',
    },
    {
      id: '2',
      name: 'Fortis Hospital',
      position: [12.9615, 77.6106],
      distance: 3.1,
      eta: 9,
      traffic: 'low',
    },
    {
      id: '3',
      name: 'Apollo Hospital',
      position: [12.9937, 77.5853],
      distance: 5.8,
      eta: 16,
      traffic: 'high',
    },
    {
      id: '4',
      name: 'Columbia Asia Hospital',
      position: [12.9559, 77.5851],
      distance: 3.9,
      eta: 11,
      traffic: 'medium',
    },
  ])

  // Get user's location on mount
  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const userPos: [number, number] = [position.coords.latitude, position.coords.longitude]
          setAmbulancePosition(userPos)
        },
        (error) => {
          console.log('Using default Bangalore location:', error)
        }
      )
    }
  }, [])

  // Simulate drone movement along route when deployed
  useEffect(() => {
    if (!droneStatus.isDeployed || !selectedHospital || routeCoordinates.length === 0) return

    const interval = setInterval(() => {
      setDroneStatus((prev) => {
        if (!prev.position) return prev

        // Check if drone has reached hospital
        const distanceToHospital = calculateDistance(prev.position, selectedHospital.position)
        
        if (distanceToHospital < 0.1 && !prev.hasReachedHospital) {
          console.log('[v0] Drone reached hospital, waiting for ambulance')
          return {
            ...prev,
            hasReachedHospital: true,
            speed: 0,
            position: selectedHospital.position,
          }
        }

        // If drone reached hospital, stay there until ambulance arrives
        if (prev.hasReachedHospital) {
          return prev
        }

        // Calculate distance from ambulance
        const distanceFromAmbulance = calculateDistance(prev.position, ambulancePosition)

        // Check if at intersection (waypoint) - wait for ambulance
        const isAtIntersection = prev.currentRouteIndex > 0 && prev.currentRouteIndex % 5 === 0 // Every 5th waypoint
        if (isAtIntersection && distanceFromAmbulance > 0.3 && !prev.isWaitingAtIntersection) {
          console.log('[v0] Drone waiting at intersection for ambulance')
          return {
            ...prev,
            isWaitingAtIntersection: true,
            speed: 0,
          }
        }

        // If waiting at intersection, check if ambulance is close enough to continue
        if (prev.isWaitingAtIntersection) {
          if (distanceFromAmbulance < 0.25) {
            console.log('[v0] Ambulance caught up, drone continuing')
            return {
              ...prev,
              isWaitingAtIntersection: false,
            }
          }
          return prev // Keep waiting
        }

        // Check battery level and hover logic
        if (prev.batteryLevel <= 20 && !prev.isHovering) {
          console.log('[v0] Drone battery at 20%, entering hover mode')
          return {
            ...prev,
            isHovering: true,
            speed: 0,
            altitude: 15,
          }
        }

        // If hovering, wait for ambulance to catch up
        if (prev.isHovering) {
          if (distanceFromAmbulance < 0.3) {
            console.log('[v0] Ambulance caught up, recalling drone')
            return {
              isDeployed: false,
              batteryLevel: prev.batteryLevel,
              rangeFromAmbulance: 0,
              altitude: 0,
              speed: 0,
              position: null,
              isHovering: false,
              routeCoordinates: [],
              currentRouteIndex: 0,
            }
          }
          // Stay in same position
          return {
            ...prev,
            rangeFromAmbulance: parseFloat(distanceFromAmbulance.toFixed(2)),
          }
        }

        // Check if drone is more than 1km ahead - STOP moving
        if (distanceFromAmbulance >= 1.0) {
          console.log('[v0] Drone at 1km limit - STOPPING. Distance:', distanceFromAmbulance.toFixed(2), 'km')
          return {
            ...prev,
            rangeFromAmbulance: parseFloat(distanceFromAmbulance.toFixed(2)),
            speed: 0, // Stop completely
          }
        }

        // Normal speed when within range
        let speedMultiplier = 1
        
        // Slow down when approaching 1km limit
        if (distanceFromAmbulance > 0.8) {
          speedMultiplier = 0.2 // Slow down significantly
          console.log('[v0] Drone slowing down - approaching 1km limit')
        }

        // Move along route coordinates
        const nextIndex = Math.min(prev.currentRouteIndex + 1, routeCoordinates.length - 1)
        const targetPosition = routeCoordinates[nextIndex]

        if (!targetPosition) return prev

        const [droneLat, droneLng] = prev.position
        const [targetLat, targetLng] = targetPosition

        // Calculate movement towards next waypoint (much faster for quick arrival)
        const latDiff = (targetLat - droneLat) * 0.5 * speedMultiplier
        const lngDiff = (targetLng - droneLng) * 0.5 * speedMultiplier

        const newPosition: [number, number] = [droneLat + latDiff, droneLng + lngDiff]

        // Check if we've reached the current waypoint (larger threshold to prevent stalling)
        const distanceToWaypoint = calculateDistance(newPosition, targetPosition)
        const newRouteIndex = distanceToWaypoint < 0.08 ? nextIndex : prev.currentRouteIndex

        // Decrease battery based on distance and time (increased by 200% from original 0.225)
        const newBattery = Math.max(0, prev.batteryLevel - 0.675)

        return {
          ...prev,
          position: newPosition,
          rangeFromAmbulance: parseFloat(distanceFromAmbulance.toFixed(2)),
          batteryLevel: parseFloat(newBattery.toFixed(1)),
          speed: distanceFromAmbulance > 0.8 ? 10 : 45,
          altitude: 10 + Math.random() * 10, // Random altitude between 10-20m, average 15m
          currentRouteIndex: newRouteIndex,
        }
      })
    }, 1000)

    return () => clearInterval(interval)
  }, [droneStatus.isDeployed, selectedHospital, ambulancePosition, routeCoordinates])

  // Track ambulance route index separately
  const [ambulanceRouteIndex, setAmbulanceRouteIndex] = useState(0)

  // Simulate ambulance movement along route
  useEffect(() => {
    if (!selectedHospital || !droneStatus.isDeployed || routeCoordinates.length === 0) return

    const interval = setInterval(() => {
      setAmbulancePosition((prev) => {
        // If drone has reached hospital, ambulance should reach drone's exact position
        if (droneStatus.hasReachedHospital && droneStatus.position) {
          const distanceToDrone = calculateDistance(prev, droneStatus.position)
          
          // Stop if reached drone position at hospital
          if (distanceToDrone < 0.03) {
            console.log('[v0] Ambulance reached drone at hospital position')
            if (!ambulanceReachedHospital) {
              setAmbulanceReachedHospital(true)
            }
            return droneStatus.position // Snap to drone position (which is at hospital)
          }
          
          // Move directly toward drone position at hospital
          const [ambulanceLat, ambulanceLng] = prev
          const [droneLat, droneLng] = droneStatus.position
          
          const latDiff = (droneLat - ambulanceLat) * 0.35
          const lngDiff = (droneLng - ambulanceLng) * 0.35
          
          return [ambulanceLat + latDiff, ambulanceLng + lngDiff]
        }

        // Normal route following when drone hasn't reached yet
        const distanceToHospital = calculateDistance(prev, selectedHospital.position)
        
        // Get the next waypoint to move towards
        const targetPosition = routeCoordinates[ambulanceRouteIndex]
        
        // If no target position or at end of route, move directly to hospital
        if (!targetPosition || ambulanceRouteIndex >= routeCoordinates.length - 1) {
          console.log('[v0] Moving ambulance directly to hospital')
          const [ambulanceLat, ambulanceLng] = prev
          const [hospitalLat, hospitalLng] = selectedHospital.position
          
          const latDiff = (hospitalLat - ambulanceLat) * 0.35
          const lngDiff = (hospitalLng - ambulanceLng) * 0.35
          
          return [ambulanceLat + latDiff, ambulanceLng + lngDiff]
        }

        const [ambulanceLat, ambulanceLng] = prev
        const [targetLat, targetLng] = targetPosition

        // Calculate distance to current waypoint
        const distanceToWaypoint = calculateDistance(prev, targetPosition)

        // If close enough to current waypoint, move to next one (larger threshold to prevent looping)
        if (distanceToWaypoint < 0.05) {
          setAmbulanceRouteIndex((idx) => {
            const newIdx = Math.min(idx + 1, routeCoordinates.length - 1)
            console.log('[v0] Ambulance reached waypoint', idx, '-> moving to', newIdx)
            return newIdx
          })
        }

        // Ambulance moves slower than drone but much faster to reach destination quickly
        const latDiff = (targetLat - ambulanceLat) * 0.35
        const lngDiff = (targetLng - ambulanceLng) * 0.35

        const newPosition: [number, number] = [ambulanceLat + latDiff, ambulanceLng + lngDiff]
        
        return newPosition
      })
    }, 1000)

    return () => clearInterval(interval)
  }, [selectedHospital, droneStatus.isDeployed, routeCoordinates, ambulanceRouteIndex, ambulanceReachedHospital, droneStatus.hasReachedHospital, droneStatus.position])

  // Reset ambulance route index when route changes
  useEffect(() => {
    if (routeCoordinates.length > 0 && !droneStatus.isDeployed) {
      setAmbulanceRouteIndex(0)
    }
  }, [routeCoordinates, droneStatus.isDeployed])

  // Check if both reached hospital and complete navigation
  useEffect(() => {
    if (droneStatus.hasReachedHospital && ambulanceReachedHospital && !navigationComplete) {
      // Verify both are stationary at the same position
      if (droneStatus.position && droneStatus.speed === 0) {
        const distance = calculateDistance(ambulancePosition, droneStatus.position)
        if (distance < 0.03) {
          console.log('[v0] Both drone and ambulance stationary at hospital - trip complete!')
          setNavigationComplete(true)
          
          // Recall drone and reset with full battery after showing completion
          setTimeout(() => {
            setDroneStatus({
              isDeployed: false,
              batteryLevel: 100,
              rangeFromAmbulance: 0,
              altitude: 0,
              speed: 0,
              position: null,
              isHovering: false,
              routeCoordinates: [],
              currentRouteIndex: 0,
              hasReachedHospital: false,
              isWaitingAtIntersection: false,
            })
          }, 3000)
        }
      }
    }
  }, [droneStatus.hasReachedHospital, ambulanceReachedHospital, navigationComplete, droneStatus.position, droneStatus.speed, ambulancePosition])

  const calculateDistance = (pos1: [number, number], pos2: [number, number]): number => {
    const [lat1, lon1] = pos1
    const [lat2, lon2] = pos2
    const R = 6371 // Radius of the Earth in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180
    const dLon = ((lon2 - lon1) * Math.PI) / 180
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2)
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    return R * c
  }

  const handleDeployDrone = () => {
    if (!selectedHospital) {
      alert('Please select a destination hospital first!')
      return
    }

    if (droneStatus.isDeployed) {
      // Recall drone
      setDroneStatus({
        isDeployed: false,
        batteryLevel: droneStatus.batteryLevel,
        rangeFromAmbulance: 0,
        altitude: 0,
        speed: 0,
        position: null,
        isHovering: false,
        routeCoordinates: [],
        currentRouteIndex: 0,
        hasReachedHospital: false,
        isWaitingAtIntersection: false,
      })
      setNavigationComplete(false)
      setAmbulanceReachedHospital(false)
    } else {
      // Deploy drone
      setDroneStatus({
        isDeployed: true,
        batteryLevel: droneStatus.batteryLevel,
        rangeFromAmbulance: 0,
        altitude: 15,
        speed: 45,
        position: ambulancePosition,
        isHovering: false,
        routeCoordinates: routeCoordinates,
        currentRouteIndex: 0,
        hasReachedHospital: false,
        isWaitingAtIntersection: false,
      })
      setNavigationComplete(false)
      setAmbulanceReachedHospital(false)
    }
  }

  const handleSelectHospital = (hospital: Hospital) => {
    setSelectedHospital(hospital)
  }

  const getBatteryColor = (level: number): string => {
    if (level > 60) return 'text-green-500'
    if (level > 30) return 'text-yellow-500'
    return 'text-red-500'
  }

  const getTrafficColor = (traffic: string): string => {
    switch (traffic) {
      case 'low':
        return 'bg-green-500'
      case 'medium':
        return 'bg-yellow-500'
      case 'high':
        return 'bg-red-500'
      default:
        return 'bg-gray-500'
    }
  }

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2">
              <Plane className="h-8 w-8 text-primary" />
              Emergency Drone Navigation System
            </h1>
            <p className="text-muted-foreground mt-1">
              Autonomous drone deployment for ambulance route clearing
            </p>
          </div>
          {droneStatus.isDeployed && (
            <Badge variant="default" className="h-8 px-4 bg-green-500">
              <Radio className="h-4 w-4 mr-2 animate-pulse" />
              Drone Active
            </Badge>
          )}
        </div>

        {/* Drone Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Battery className={`h-4 w-4 ${getBatteryColor(droneStatus.batteryLevel)}`} />
                Battery Level
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{droneStatus.batteryLevel}%</div>
              <div className="w-full bg-muted rounded-full h-2 mt-2">
                <div
                  className={`h-2 rounded-full transition-all ${
                    droneStatus.batteryLevel > 60
                      ? 'bg-green-500'
                      : droneStatus.batteryLevel > 30
                      ? 'bg-yellow-500'
                      : 'bg-red-500'
                  }`}
                  style={{ width: `${droneStatus.batteryLevel}%` }}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <MapPin className="h-4 w-4 text-blue-500" />
                Range from Ambulance
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{droneStatus.rangeFromAmbulance} km</div>
              <p className="text-xs text-muted-foreground mt-1">Max range: 10 km</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Navigation className="h-4 w-4 text-purple-500" />
                Altitude
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{Math.round(droneStatus.altitude)} m</div>
              <p className="text-xs text-muted-foreground mt-1">Range: 10-20m</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Radio className="h-4 w-4 text-orange-500" />
                Speed
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{droneStatus.speed} km/h</div>
              <p className="text-xs text-muted-foreground mt-1">Max: 60 km/h</p>
            </CardContent>
          </Card>
        </div>

        {/* Alerts */}
        {navigationComplete && (
          <Alert className="bg-green-500/10 border-green-500">
            <CheckCircle2 className="h-4 w-4 text-green-500" />
            <AlertDescription className="text-green-700">
              <div className="font-semibold mb-1">Navigation Completed Successfully!</div>
              <div className="text-sm space-y-1">
                <div>✓ Ambulance arrived at {selectedHospital?.name}</div>
                <div>✓ Drone returned to ambulance (Battery: 100%)</div>
                <div>✓ Route cleared successfully for emergency response</div>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {droneStatus.isWaitingAtIntersection && droneStatus.isDeployed && (
          <Alert className="bg-blue-500/10 border-blue-500">
            <Radio className="h-4 w-4 text-blue-500" />
            <AlertDescription className="text-blue-700">
              Drone waiting at intersection. Ambulance approaching to proceed together.
            </AlertDescription>
          </Alert>
        )}

        {droneStatus.isHovering && droneStatus.isDeployed && (
          <Alert className="bg-yellow-500/10 border-yellow-500">
            <AlertTriangle className="h-4 w-4 text-yellow-500" />
            <AlertDescription className="text-yellow-700">
              Drone hovering at 20% battery. Waiting for ambulance to catch up for automatic recall.
            </AlertDescription>
          </Alert>
        )}

        {droneStatus.batteryLevel < 30 && droneStatus.isDeployed && !droneStatus.isHovering && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              Low battery warning! Drone will hover at 20% battery and return to ambulance automatically.
            </AlertDescription>
          </Alert>
        )}

        {droneStatus.rangeFromAmbulance > 0.9 && droneStatus.isDeployed && !droneStatus.isHovering && (
          <Alert className="bg-blue-500/10 border-blue-500">
            <Radio className="h-4 w-4 text-blue-500" />
            <AlertDescription className="text-blue-700">
              Drone approaching 1km range limit. Speed reduced to maintain safe distance from ambulance.
            </AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Hospital Selection */}
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle>Nearby Hospitals</CardTitle>
              <CardDescription>Select optimal route based on distance and traffic</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {hospitals.map((hospital) => (
                <Card
                  key={hospital.id}
                  className={`cursor-pointer transition-all hover:shadow-md ${
                    selectedHospital?.id === hospital.id ? 'ring-2 ring-primary' : ''
                  }`}
                  onClick={() => handleSelectHospital(hospital)}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1">
                        <h3 className="font-semibold text-sm">{hospital.name}</h3>
                        <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          <span>{hospital.distance} km</span>
                          <span>•</span>
                          <span>{hospital.eta} min</span>
                        </div>
                      </div>
                      {selectedHospital?.id === hospital.id && (
                        <CheckCircle2 className="h-5 w-5 text-primary" />
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                      <span className="text-xs text-muted-foreground">Traffic:</span>
                      <div className="flex items-center gap-1">
                        <div className={`h-2 w-2 rounded-full ${getTrafficColor(hospital.traffic)}`} />
                        <span className="text-xs capitalize">{hospital.traffic}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}

              {/* Deploy Button */}
              <Button
                onClick={handleDeployDrone}
                disabled={!selectedHospital}
                className="w-full mt-4"
                size="lg"
                variant={droneStatus.isDeployed ? 'destructive' : 'default'}
              >
                {droneStatus.isDeployed ? (
                  <>
                    <Radio className="mr-2 h-4 w-4" />
                    Recall Drone
                  </>
                ) : (
                  <>
                    <Plane className="mr-2 h-4 w-4" />
                    Deploy Drone
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          {/* Map */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Live Navigation Map</CardTitle>
              <CardDescription>
                Real-time tracking of ambulance, drone, and optimal routes to hospitals
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MapComponent
                ambulancePosition={ambulancePosition}
                dronePosition={droneStatus.position}
                hospitals={hospitals}
                selectedHospital={selectedHospital}
                isDroneDeployed={droneStatus.isDeployed}
                onRouteCalculated={setRouteCoordinates}
                isDroneHovering={droneStatus.isHovering}
              />
            </CardContent>
          </Card>
        </div>

        {/* Route Information */}
        {selectedHospital && (
          <Card>
            <CardHeader>
              <CardTitle>Active Route Information</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Destination</p>
                  <p className="font-semibold">{selectedHospital.name}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Distance</p>
                  <p className="font-semibold">{selectedHospital.distance} km</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Estimated Time</p>
                  <p className="font-semibold">{selectedHospital.eta} minutes</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Traffic Status</p>
                  <div className="flex items-center gap-2">
                    <div className={`h-2 w-2 rounded-full ${getTrafficColor(selectedHospital.traffic)}`} />
                    <p className="font-semibold capitalize">{selectedHospital.traffic}</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
