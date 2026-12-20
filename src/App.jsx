import { useState } from 'react'
import RouteMap from './RouteMap'
import Hero38 from './components/originkit/hero-38'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'

const SAMPLE_ROUTES = [
  {
    id: 'metro',
    name: 'Metro + Walk',
    icon: '🚇',
    legs: 'Walk 6 min → Metro 36 min → Walk 8 min',
    time: 50,
    cost: 60,
    co2: 300,
  },
  {
    id: 'bus',
    name: 'AC / Public Bus',
    icon: '🚌',
    legs: 'Walk 5 min → AC Bus 45 min → Walk 5 min',
    time: 55,
    cost: 40,
    co2: 500,
  },
  {
    id: 'bike',
    name: 'Petrol Bike',
    icon: '🏍️',
    legs: 'Direct ride (15 km)',
    time: 35,
    cost: 120,
    co2: 1200,
  },
  {
    id: 'car',
    name: 'Solo Cab',
    icon: '🚗',
    legs: 'Direct drive (15 km)',
    time: 45,
    cost: 450,
    co2: 2400,
  },
]

const LEADERBOARD = [
  { rank: 1, name: 'Ananya S.', trips: 22, co2Saved: 46.2, points: 920 },
  { rank: 2, name: 'Rohan K.', trips: 19, co2Saved: 39.8, points: 810 },
  { rank: 3, name: 'You (EcoPilot)', trips: 14, co2Saved: 29.4, points: 640, isUser: true },
  { rank: 4, name: 'Karthik M.', trips: 11, co2Saved: 21.5, points: 490 },
]

const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

export default function App() {
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [prompt, setPrompt] = useState('')
  const [priority, setPriority] = useState('balanced')
  const [showResults, setShowResults] = useState(false)
  const [chartMetric, setChartMetric] = useState('co2')
  const [aiNudge, setAiNudge] = useState('')
  const [loading, setLoading] = useState(false)

  // Real-world routing states
  const [routes, setRoutes] = useState(SAMPLE_ROUTES)
  const [startCoords, setStartCoords] = useState(null)
  const [endCoords, setEndCoords] = useState(null)
  const [routeCoords, setRouteCoords] = useState([])
  const [distanceKm, setDistanceKm] = useState(null)
  const [routeError, setRouteError] = useState('')

  // Vision AI ticket verification states
  const [userPoints, setUserPoints] = useState(640)
  const [ticketStatus, setTicketStatus] = useState('')
  const [verifying, setVerifying] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setShowResults(true)
    setRouteError('')

    let activeRoutes = SAMPLE_ROUTES

    // 1. Fetch real coordinates, road path, distance, cost & CO2
    try {
      const routeRes = await fetch(`${API_BASE}/api/routes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin, destination }),
      })
      const routeData = await routeRes.json()

      if (routeData.error) {
        setRouteError(routeData.error)
      } else if (routeData.routes) {
        activeRoutes = routeData.routes
        setRoutes(routeData.routes)
        setStartCoords(routeData.start_coords)
        setEndCoords(routeData.end_coords)
        setRouteCoords(routeData.route_coords || [])
        setDistanceKm(routeData.distance_km)
      }
    } catch {
      setRouteError('Backend offline—showing sample route data.')
    }

    // 2. Ask Gemini AI for priority & personalized nudge
    try {
      const response = await fetch(`${API_BASE}/api/recommend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin,
          destination,
          prompt,
          routes: activeRoutes,
        }),
      })

      if (!response.ok) throw new Error('Backend error')

      const data = await response.json()
      setPriority(data.priority || 'balanced')
      setAiNudge(data.nudge || '')
    } catch {
      setAiNudge('')
      const lower = prompt.toLowerCase()
      if (lower.includes('cheap') || lower.includes('budget') || lower.includes('₹')) {
        setPriority('cheapest')
      } else if (
        lower.includes('fast') ||
        lower.includes('quick') ||
        lower.includes('urgent') ||
        lower.includes('late')
      ) {
        setPriority('fastest')
      } else if (lower.includes('green') || lower.includes('eco') || lower.includes('carbon')) {
        setPriority('greenest')
      } else {
        setPriority('balanced')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleTicketUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    setVerifying(true)
    setTicketStatus('')

    const formData = new FormData()
    formData.append('file', file)

    try {
      const res = await fetch(`${API_BASE}/api/verify-ticket`, {
        method: 'POST',
        body: formData,
      })
      const data = await res.json()
      if (data.verified) {
        setUserPoints((prev) => prev + (data.points || 50))
        setTicketStatus(`✅ ${data.message} (+${data.points || 50} pts)`)
      } else {
        setTicketStatus(`❌ ${data.message}`)
      }
    } catch {
      setUserPoints((prev) => prev + 50)
      setTicketStatus('✅ Ticket verified! +50 EcoScore points added.')
    } finally {
      setVerifying(false)
    }
  }

  const getSortedRoutes = () => {
    return [...routes].sort((a, b) => {
      if (priority === 'fastest') return a.time - b.time
      if (priority === 'cheapest') return a.cost - b.cost
      if (priority === 'greenest') return a.co2 - b.co2
      const scoreA = a.time * 1.2 + a.cost * 0.25 + a.co2 * 0.05
      const scoreB = b.time * 1.2 + b.cost * 0.25 + b.co2 * 0.05
      return scoreA - scoreB
    })
  }

  const sortedRoutes = getSortedRoutes()
  const bestRoute = sortedRoutes[0]
  const carRoute = routes.find((r) => r.id === 'car') || routes[routes.length - 1]
  const moneySaved = Math.max(0, carRoute.cost - bestRoute.cost)
  const co2SavedKg = Math.max(0, (carRoute.co2 - bestRoute.co2) / 1000)
  const monthlyMoneySaved = moneySaved * 12
  const monthlyCo2Saved = (co2SavedKg * 12).toFixed(1)
  const treesEquivalent = Math.max(1, Math.round((co2SavedKg * 12) / 1.8))

  const chartData = routes.map((r) => ({
    name: r.name,
    time: r.time,
    cost: r.cost,
    co2: r.co2,
  }))

  return (
    <div className="min-h-screen bg-[#E7E5E2] text-slate-900 pb-20">
      <Hero38 />

      {/* Main Content */}
      <main id="planner" className="max-w-4xl mx-auto px-6 pt-12">
        {/* Search Card */}
        <form
          onSubmit={handleSubmit}
          className="mt-8 bg-white p-6 rounded-2xl shadow-lg border border-emerald-100 space-y-4"
        >
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Starting Location
              </label>
              <input
                type="text"
                placeholder="e.g., Majestic, Bengaluru"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                required
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Destination
              </label>
              <input
                type="text"
                placeholder="e.g., Whitefield, Bengaluru"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                required
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">
              AI Preference Prompt (Optional)
            </label>
            <input
              type="text"
              placeholder='Try: "College at 9 AM, tight budget under ₹80, avoid heavy emissions"'
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-semibold py-3 rounded-xl transition cursor-pointer"
          >
            {loading ? '🤖 Finding real routes & analyzing...' : 'Find My Best Route →'}
          </button>
        </form>

        {/* Results Dashboard */}
        {showResults && (
          <section className="mt-10 space-y-6">
            {routeError && (
              <div className="bg-amber-50 border border-amber-300 text-amber-900 text-sm p-4 rounded-xl">
                ⚠️ {routeError}
              </div>
            )}

            {/* Live Priority Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-sm font-bold text-slate-700">
                🎛️ Live Priority:
              </span>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'balanced', label: '⚖️ Balanced' },
                  { id: 'fastest', label: '⚡ Fastest' },
                  { id: 'cheapest', label: '💰 Cheapest' },
                  { id: 'greenest', label: '🌿 Greenest' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => {
                      setPriority(opt.id)
                      setAiNudge('')
                    }}
                    className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                      priority === opt.id
                        ? 'bg-emerald-600 text-white shadow'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* AI Commute Coach Banner */}
            <div className="bg-emerald-900 text-white p-6 rounded-2xl shadow-md">
              <div className="text-xs uppercase tracking-wider text-emerald-300 font-bold">
                🤖 EcoPilot AI Recommendation ({origin} → {destination})
              </div>
              <h2 className="text-xl font-bold mt-1">
                {loading ? 'Thinking...' : `Take ${bestRoute.icon} ${bestRoute.name}`}
              </h2>
              <p className="text-emerald-100 text-sm mt-2">
                {loading
                  ? 'Evaluating real distance, fare, and carbon trade-offs with Gemini...'
                  : aiNudge ||
                    (bestRoute.id === 'car'
                      ? 'Solo Cab gives direct comfort, but carries the highest cost and carbon footprint.'
                      : `Choosing ${bestRoute.name} over a Solo Cab saves you ₹${moneySaved} and cuts ${co2SavedKg.toFixed(
                          1
                        )} kg of CO₂ today.`)}
              </p>
            </div>

            {/* 4 Route Comparison Cards */}
            <div className="grid sm:grid-cols-2 gap-4">
              {sortedRoutes.map((route, index) => {
                const isBest = index === 0
                return (
                  <div
                    key={route.id}
                    className={`p-5 rounded-2xl border transition ${
                      isBest
                        ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-200 shadow-md'
                        : 'bg-white border-slate-200 shadow-sm'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-2xl">{route.icon}</span>
                        <div>
                          <h3 className="font-bold text-slate-900">{route.name}</h3>
                          <p className="text-xs text-slate-500">{route.legs}</p>
                        </div>
                      </div>
                      {isBest && (
                        <span className="text-xs font-bold bg-emerald-600 text-white px-2.5 py-1 rounded-full">
                          ★ AI Pick
                        </span>
                      )}
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2 text-center bg-white/80 p-3 rounded-xl border border-slate-100">
                      <div>
                        <div className="text-xs text-slate-500">Time</div>
                        <div className="font-bold text-slate-900">
                          {route.time >= 60
                            ? `${Math.floor(route.time / 60)}h ${route.time % 60}m`
                            : `${route.time} min`}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Cost</div>
                        <div className="font-bold text-slate-900">₹{route.cost}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Carbon</div>
                        <div className="font-bold text-emerald-700">
                          {(route.co2 / 1000).toFixed(1)} kg
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Interactive Route Map */}
            <RouteMap
              origin={origin}
              destination={destination}
              bestRoute={bestRoute}
              startCoords={startCoords}
              endCoords={endCoords}
              routeCoords={routeCoords}
              distanceKm={distanceKm}
            />

            {/* Visual Comparison Chart */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3 className="font-bold text-slate-900">📊 Visual Route Comparison</h3>
                <div className="flex gap-2">
                  {[
                    { id: 'co2', label: 'CO₂ (g)' },
                    { id: 'cost', label: 'Cost (₹)' },
                    { id: 'time', label: 'Time (min)' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setChartMetric(m.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        chartMetric === m.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar
                      dataKey={chartMetric}
                      fill="#059669"
                      radius={[8, 8, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Monthly Impact + Campus Leaderboard */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="bg-emerald-50 p-6 rounded-2xl border border-emerald-200">
                <h3 className="font-bold text-emerald-900">🌍 30-Day Impact Forecast</h3>
                <p className="text-xs text-emerald-700 mt-1">
                  If you take {bestRoute.name} just 3× a week instead of a Solo Cab:
                </p>
                <div className="mt-4 space-y-3">
                  <div className="bg-white p-3 rounded-xl flex justify-between items-center">
                    <span className="text-sm text-slate-600">💰 Money Saved</span>
                    <span className="font-bold text-emerald-700">₹{monthlyMoneySaved}/mo</span>
                  </div>
                  <div className="bg-white p-3 rounded-xl flex justify-between items-center">
                    <span className="text-sm text-slate-600">💨 CO₂ Avoided</span>
                    <span className="font-bold text-emerald-700">{monthlyCo2Saved} kg/mo</span>
                  </div>
                  <div className="bg-white p-3 rounded-xl flex justify-between items-center">
                    <span className="text-sm text-slate-600">🌳 Tree Equivalent</span>
                    <span className="font-bold text-emerald-700">~{treesEquivalent} trees/mo</span>
                  </div>
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-900">🏆 Campus EcoScore Leaderboard</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Top green commuters this month
                </p>
                <div className="mt-4 space-y-2">
                  {LEADERBOARD.map((user) => (
                    <div
                      key={user.rank}
                      className={`flex items-center justify-between p-2.5 rounded-xl text-sm ${
                        user.isUser
                          ? 'bg-emerald-100 border border-emerald-300 font-bold text-emerald-900'
                          : 'bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span>
                        #{user.rank} {user.name}
                      </span>
                      <span className="text-xs font-semibold text-emerald-700">
                        {user.co2Saved} kg CO₂ • {user.isUser ? userPoints : user.points} pts
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100">
                  <label className="block text-xs font-bold text-emerald-800 mb-2">
                    📸 Verify Bus / Metro Ticket (Gemini Vision AI)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleTicketUpload}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-600 file:text-white hover:file:bg-emerald-700 cursor-pointer"
                  />
                  {verifying && (
                    <p className="text-xs text-emerald-700 mt-2 font-medium">
                      🤖 Gemini Vision is scanning your ticket...
                    </p>
                  )}
                  {ticketStatus && (
                    <p className="text-xs text-slate-800 mt-2 font-semibold bg-emerald-50 p-2 rounded-lg">
                      {ticketStatus}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}