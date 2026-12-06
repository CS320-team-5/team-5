import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { MapPin, Send, ShoppingBasket } from 'lucide-react'
import {
  confirmCartPayment, deleteMyCart, getCartMembers, getCartMessages, getMyMessageCarts,
  getMyProfile, getPublicUser, leaveMyCart, sendCartMessage,
  updateCartMessage, deleteCartMessage, updateMyCartStatus, updateMyContribution,
} from '../services/message'
import JoinCartDialog from '../components/cart/JoinCartDialog'
import { toCard } from '../services/cart'
import '../styles/dashboard.css'
import '../styles/messaging.css'
import AppHomeLink from '../components/AppHomeLink'

const initialsFor = (name) => (name || '?').split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase()
const formatTime = (timestamp) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const isOpen = (cart) => cart?.status === 'Active' && Date.parse(cart.deadline) > Date.now()
const canMessage = (cart) => ['Active', 'Closed'].includes(cart?.status)
const cartExpired = (cart) => Date.parse(cart?.deadline) <= Date.now()
const isFinal = (cart) => ['Completed', 'Canceled'].includes(cart?.status)
const formatDeadline = (deadline) => new Date(deadline).toLocaleString([], {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
})
const chronological = (left, right) => {
  const byTime = Date.parse(left.timestamp) - Date.parse(right.timestamp)
  return byTime || (Number(left.messageid) - Number(right.messageid))
}
const isBeforeMessage = (message, boundary) => chronological(message, boundary) < 0
const noMembers = []

function normalizeCartMemberships(rows, userId) {
  return (rows || []).map(row => {
    if (row?.cart) {
      const { cart: cartData, ...membership } = row
      return { ...cartData, ...membership }
    }
    // Keep older local test fixtures usable while the live endpoint returns
    // the membership envelope from GET /api/cart/mine.
    return {
      ...row,
      relationship: row.relationship ?? (row.owneruserid === userId ? 'owner' : 'participant'),
      my_participation: row.my_participation ?? null,
    }
  })
}

function MessagingPage() {
  const { cartId: routeId } = useParams()
  const navigate = useNavigate()
  const selectedId = routeId ? Number(routeId) : null
  const validId = selectedId != null && Number.isSafeInteger(selectedId) && selectedId > 0
  const [carts, setCarts] = useState([])
  const [profile, setProfile] = useState(null)
  const [roster, setRoster] = useState(null)
  const [paymentByCart, setPaymentByCart] = useState({})
  // Chat data is keyed by cart so responses for cart A cannot appear in cart B.
  const [messagesByCart, setMessagesByCart] = useState({})
  const [pagesByCart, setPagesByCart] = useState({})
  const [names, setNames] = useState({})
  const [drafts, setDrafts] = useState({})
  const [loadingCarts, setLoadingCarts] = useState(true)
  const [loadingChat, setLoadingChat] = useState(false)
  const [error, setError] = useState('')
  const [chatError, setChatError] = useState('')
  const messageList = useRef(null)
  const wasNearBottom = useRef(true)
  const scrollAfterSend = useRef(false)
  const previousVisibleMessages = useRef({ cartId: null, ids: new Set() })
  const cartRequestId = useRef(0)
  const participantMutationVersion = useRef({})
  const olderPageLoaded = useRef({})
  const suppressNextAutoScroll = useRef(false)
  const participantOperationByCart = useRef({})
  const [joinCart, setJoinCart] = useState(null)
  const [editingMessage, setEditingMessage] = useState(null)
  const [messageMutations, setMessageMutations] = useState({})
  const messageMutationInFlight = useRef({})
  const [cartAction, setCartAction] = useState({})
  const cart = carts.find(item => item.cartid === selectedId)
  const cartId = cart?.cartid
  const currentRoster = roster?.cartId === cartId ? roster : null
  const members = currentRoster?.members ?? noMembers
  const ownContribution = members.find(member => member.userid === profile?.userid)
  const draft = drafts[selectedId] ?? ''
  const messages = messagesByCart[selectedId] ?? []
  const myParticipation = cart?.my_participation
  const isCurrentMember = myParticipation?.status === 'Active'
  const canViewRoster = Boolean(cart && (cart.relationship === 'owner' || isCurrentMember))
  const canViewConversation = Boolean(cart && isCurrentMember)
  const canSend = canViewConversation && canMessage(cart)
  const acceptingMembers = isOpen(cart)
  const percentage = cart?.minimumamount ? Math.round(Number(cart.currentamount) / Number(cart.minimumamount) * 100) : 0
  const [contribution, setContribution] = useState('')
  const [savingContributions, setSavingContributions] = useState([])
  const [contributionResults, setContributionResults] = useState({})
  const savingContribution = savingContributions.includes(selectedId)
  const contributionError = contributionResults[selectedId]?.error ?? ''
  const contributionSuccess = contributionResults[selectedId]?.success ?? ''
  const myParticipant = members.find(
    member => member.cartid === selectedId && member.userid === profile?.userid && member.status === 'Active'
  ) || (myParticipation?.status === 'Active' ? myParticipation : null)
  const currentPage = pagesByCart[selectedId] ?? { nextCursor: null, hasMore: false, loadingOlder: false }
  const currentAction = cartAction[selectedId] ?? {}
  const payment = paymentByCart[selectedId]
  useEffect(() => {
    setContribution(myParticipant ? String(myParticipant.amountcontributed) : '')
  }, [selectedId, myParticipant?.amountcontributed])
  useEffect(() => {
    let active = true
    Promise.all([getMyProfile(), getMyMessageCarts()]).then(([user, result]) => {
      if (!active) return
      setProfile(user)
      setNames({ [user.userid]: user.name || 'You' })
      setCarts(normalizeCartMemberships(result, user.userid))
    }).catch(reason => { if (active) setError(reason.message) })
      .finally(() => { if (active) setLoadingCarts(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (loadingCarts) return
    let active = true
    let reading = false
    const refreshCarts = async () => {
      if (reading) return
      reading = true
      const requestId = ++cartRequestId.current
      try {
        const latest = await getMyMessageCarts()
        if (active && requestId === cartRequestId.current) {
          setCarts(normalizeCartMemberships(latest, profile?.userid))
          setError('')
        }
      } catch (reason) {
        if (active && requestId === cartRequestId.current) setError(reason.message)
      } finally { reading = false }
    }
    const interval = window.setInterval(refreshCarts, 15000)
    return () => { active = false; window.clearInterval(interval) }
  }, [loadingCarts, profile?.userid])

  useEffect(() => {
    setChatError('')
    if (!validId || loadingCarts || cartId == null || !canViewConversation && !canViewRoster) {
      setLoadingChat(false)
      return
    }
    let active = true
    setLoadingChat(canViewConversation)
    let readingMessages = false
    const refresh = async () => {
      if (!canViewConversation) return
      if (readingMessages) return
      readingMessages = true
      try {
        const response = await getCartMessages(selectedId)
        const page = Array.isArray(response) ? { items: response, next_cursor: null } : response
        const received = page.items ?? []
        if (active) {
          setMessagesByCart(previous => {
            const existing = previous[selectedId] ?? []
            const receivedIds = new Set(received.map(message => String(message.messageid)))
            const boundary = received[0]
            const preserve = existing.filter(message => {
              if (message.localStatus) return true
              if (receivedIds.has(String(message.messageid))) return false
              // Keep already-loaded older pages when newer messages push them
              // beyond the first page; messages inside that window were deleted.
              return Boolean(boundary && isBeforeMessage(message, boundary))
            })
            const byId = new Map([...preserve, ...received].map(message => [String(message.messageid), message]))
            return { ...previous, [selectedId]: [...byId.values()].sort(chronological) }
          })
          if (!olderPageLoaded.current[selectedId]) {
            setPagesByCart(previous => ({
              ...previous,
              [selectedId]: {
                ...(previous[selectedId] ?? {}),
                nextCursor: page.next_cursor ?? null,
                hasMore: Boolean(page.next_cursor),
                loadingOlder: false,
              },
            }))
          }
          setChatError('')
        }
      } catch (reason) { if (active) setChatError(reason.message) }
      finally { readingMessages = false; if (active) setLoadingChat(false) }
    }
    let readingMembers = false
    async function refreshMembers() {
      if (!canViewRoster) return
      if (readingMembers) return
      readingMembers = true
      const versionAtStart = participantMutationVersion.current[cartId] ?? 0
      // A roster read started before a contribution or payment update must not
      // replace the newer participant record when it finishes afterward.
      const isCurrent = () => active &&
        (participantMutationVersion.current[cartId] ?? 0) === versionAtStart
      try {
        const members = await getCartMembers(cartId)
        if (isCurrent()) setRoster({ cartId, members })
      } catch (reason) {
        if (isCurrent()) setRoster(previous => ({
          cartId, members: previous?.cartId === cartId ? previous.members : noMembers, error: reason.message,
        }))
      } finally {
        readingMembers = false
      }
    }
    const refreshCart = () => {
      if (canViewConversation) refresh()
      refreshMembers()
    }
    refreshCart()
    const interval = window.setInterval(refreshCart, 5000)
    return () => { active = false; window.clearInterval(interval) }
  }, [selectedId, validId, loadingCarts, cartId, canViewConversation, canViewRoster])

  useEffect(() => {
    if (!profile) return
    let active = true
    const ids = [...new Set([cart?.owneruserid, ...members.map(member => member.userid), ...messages.map(message => message.userid)])]
      .filter(id => id != null && id !== profile.userid && !(id in names))
    if (ids.length) Promise.all(ids.map(async id => {
      try { const person = await getPublicUser(id); return [id, person.name || `User ${id}`] }
      catch { return [id, `User ${id}`] }
    })).then(entries => { if (active) setNames(previous => ({ ...previous, ...Object.fromEntries(entries) })) })
    return () => { active = false }
  }, [cart?.owneruserid, members, messages, names, profile])

  useEffect(() => {
    const previous = previousVisibleMessages.current
    const ids = new Set(messages.map(message => message.messageid))
    const selectionChanged = previous.cartId !== selectedId
    const added = [...ids].some(id => !previous.ids.has(id))
    previousVisibleMessages.current = { cartId: selectedId, ids }
    if (!suppressNextAutoScroll.current && messageList.current && (selectionChanged || scrollAfterSend.current || (added && wasNearBottom.current))) {
      messageList.current.scrollTop = messageList.current.scrollHeight
      wasNearBottom.current = true
    }
    suppressNextAutoScroll.current = false
    scrollAfterSend.current = false
  }, [messages, selectedId])
  async function saveContribution(event) {
    event.preventDefault()
    if (!myParticipant || !isOpen(cart) || savingContribution || participantOperationByCart.current[selectedId]) return
    const amount = contribution.trim()
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setContributionResults(previous => ({
        ...previous,
        [selectedId]: { error: 'Enter an amount greater than zero with no more than two decimal places.' },
      }))
      return
    }
    const targetCartId = selectedId
    participantOperationByCart.current[targetCartId] = 'contribution'
    setSavingContributions(previous => [...new Set([...previous, targetCartId])])
    setContributionResults(previous => ({ ...previous, [targetCartId]: {} }))
    try {
      const saved = await updateMyContribution(targetCartId, amount)
      setContribution(String(saved.amountcontributed))
      participantMutationVersion.current[targetCartId] =
        (participantMutationVersion.current[targetCartId] ?? 0) + 1
      setRoster(previous => previous?.cartId === targetCartId
        ? {
            ...previous,
            members: previous.members.map(member =>
              member.cartid === targetCartId &&
              member.userid === saved.userid
                ? saved
                : member
            ),
          }
        : previous)
      setCarts(previous => previous.map(item => item.cartid === targetCartId
        ? { ...item, my_participation: saved }
        : item))
      try {
        const requestId = ++cartRequestId.current
        const updatedCarts = await getMyMessageCarts()
        if (requestId === cartRequestId.current) setCarts(normalizeCartMemberships(updatedCarts, profile?.userid))
        setContributionResults(previous => ({
          ...previous, [targetCartId]: { success: 'Contribution saved.' },
        }))
      } catch {
        setContributionResults(previous => ({
          ...previous, [targetCartId]: { error: 'Your contribution was saved, but the cart total could not refresh. Reload the page.' },
        }))
      }
    } catch (reason) {
      setContributionResults(previous => ({
        ...previous, [targetCartId]: { error: reason.message || 'Could not save contribution.' },
      }))
    } finally {
      delete participantOperationByCart.current[targetCartId]
      setSavingContributions(previous => previous.filter(id => id !== targetCartId))
    }
  }
  function setDraft(text) { setDrafts(previous => ({ ...previous, [selectedId]: text })) }

  async function confirmPayment() {
    if (ownContribution?.paymentconfirmed !== false || payment?.pending || !canSend || participantOperationByCart.current[cartId]) return
    participantOperationByCart.current[cartId] = 'payment'
    setPaymentByCart(previous => ({ ...previous, [cartId]: { pending: true } }))
    try {
      const saved = await confirmCartPayment(cartId)
      if (saved?.paymentconfirmed !== true || saved.userid !== ownContribution.userid || saved.cartid !== cartId) {
        throw new Error('Could not verify your payment confirmation')
      }
      participantMutationVersion.current[cartId] =
        (participantMutationVersion.current[cartId] ?? 0) + 1
      setRoster(previous => previous?.cartId === cartId ? {
        ...previous, members: previous.members.map(member => member.userid === saved.userid ? saved : member),
      } : previous)
      setCarts(previous => previous.map(item => item.cartid === cartId
        ? { ...item, my_participation: saved }
        : item))
      setPaymentByCart(previous => ({ ...previous, [cartId]: {} }))
    } catch (reason) {
      setPaymentByCart(previous => ({ ...previous, [cartId]: { error: reason.message } }))
    } finally {
      delete participantOperationByCart.current[cartId]
    }
  }

  async function refreshMemberships() {
    const latest = await getMyMessageCarts()
    setCarts(normalizeCartMemberships(latest, profile?.userid))
  }

  async function changeCartStatus(status) {
    if (!cart || currentAction.pending) return
    setCartAction(previous => ({ ...previous, [cart.cartid]: { pending: true } }))
    try {
      await updateMyCartStatus(cart.cartid, status)
      await refreshMemberships()
      setCartAction(previous => ({ ...previous, [cart.cartid]: { success: `Cart ${status.toLowerCase()}.` } }))
    } catch (reason) {
      setCartAction(previous => ({ ...previous, [cart.cartid]: { error: reason.message } }))
    } finally {
      setCartAction(previous => ({ ...previous, [cart.cartid]: { ...previous[cart.cartid], pending: false } }))
    }
  }

  async function removeOrCancelCart() {
    if (!cart || currentAction.pending) return
    if (!window.confirm('Delete this cart if it has no participant history or messages; otherwise the cart will be canceled and kept in history?')) return
    setCartAction(previous => ({ ...previous, [cart.cartid]: { pending: true } }))
    try {
      await deleteMyCart(cart.cartid)
      await refreshMemberships()
      setCartAction(previous => ({ ...previous, [cart.cartid]: { success: 'Cart removed or canceled.' } }))
      navigate('/messages')
    } catch (reason) {
      setCartAction(previous => ({ ...previous, [cart.cartid]: { error: reason.message } }))
    } finally {
      setCartAction(previous => ({ ...previous, [cart.cartid]: { ...previous[cart.cartid], pending: false } }))
    }
  }

  async function leaveSelectedCart() {
    if (!cart || currentAction.pending) return
    const isOwner = cart.relationship === 'owner'
    const prompt = isOwner
      ? 'Leave this cart? Ownership will transfer to the earliest eligible active participant, or the cart will be canceled if none can take over.'
      : 'Leave this cart? You can rejoin while it is still accepting participants.'
    if (!window.confirm(prompt)) return
    setCartAction(previous => ({ ...previous, [cart.cartid]: { pending: true } }))
    try {
      await leaveMyCart(cart.cartid)
      await refreshMemberships()
      setCartAction(previous => ({ ...previous, [cart.cartid]: { success: isOwner ? 'You left. Ownership was transferred or the cart was canceled.' : 'You left the cart.' } }))
    } catch (reason) {
      setCartAction(previous => ({ ...previous, [cart.cartid]: { error: reason.message } }))
    } finally {
      setCartAction(previous => ({ ...previous, [cart.cartid]: { ...previous[cart.cartid], pending: false } }))
    }
  }

  function onJoined(targetCartId, participant) {
    setCarts(previous => previous.map(item => item.cartid === targetCartId
      ? { ...item, relationship: 'participant', my_participation: participant }
      : item))
    navigate(`/messages/${targetCartId}`)
    refreshMemberships().catch(() => {
      // The join RPC already succeeded. The regular cart refresh will retry.
    })
  }

  async function loadOlderMessages() {
    const cursor = currentPage.nextCursor
    if (!cartId || !cursor || currentPage.loadingOlder) return
    suppressNextAutoScroll.current = true
    setPagesByCart(previous => ({
      ...previous,
      [cartId]: { ...previous[cartId], loadingOlder: true },
    }))
    try {
      const response = await getCartMessages(cartId, cursor)
      const page = Array.isArray(response) ? { items: response, next_cursor: null } : response
      setMessagesByCart(previous => {
        const byId = new Map((previous[cartId] ?? []).map(message => [String(message.messageid), message]))
        for (const message of page.items ?? []) byId.set(String(message.messageid), message)
        return { ...previous, [cartId]: [...byId.values()].sort(chronological) }
      })
      olderPageLoaded.current[cartId] = true
      setPagesByCart(previous => ({
        ...previous,
        [cartId]: {
          nextCursor: page.next_cursor ?? null,
          hasMore: Boolean(page.next_cursor),
          loadingOlder: false,
        },
      }))
    } catch (reason) {
      if (selectedId === cartId) setChatError(reason.message)
      setPagesByCart(previous => ({
        ...previous,
        [cartId]: { ...previous[cartId], loadingOlder: false },
      }))
    }
  }

  async function sendMessage(text, clearDraft = false) {
    const trimmed = text.trim()
    if (!trimmed || !canSend || loadingChat || !validId) return

    // Capture the cart at submission time: navigation must not redirect this POST.
    const targetCartId = selectedId
    const temporaryId = `pending-${crypto.randomUUID()}`
    const optimistic = {
      messageid: temporaryId,
      cartid: targetCartId,
      userid: profile?.userid,
      messagetext: trimmed,
      timestamp: new Date().toISOString(),
      localStatus: 'pending',
    }
    scrollAfterSend.current = true

    // Clear only what was submitted, immediately, not when the request completes.
    // Quick replies do not disturb a draft the user is typing.
    if (clearDraft) {
      setDrafts(previous => ({ ...previous, [targetCartId]: '' }))
    }
    setChatError('')
    setMessagesByCart(previous => ({
      ...previous,
      [targetCartId]: [...(previous[targetCartId] ?? []), optimistic],
    }))

    try {
      const saved = await sendCartMessage(targetCartId, trimmed)
      setMessagesByCart(previous => {
        const withoutTemporary = (previous[targetCartId] ?? [])
          .filter(message => message.messageid !== temporaryId)
        const alreadyPresent = withoutTemporary.some(message => message.messageid === saved.messageid)
        return {
          ...previous,
          [targetCartId]: alreadyPresent ? withoutTemporary : [...withoutTemporary, { ...saved, localStatus: 'awaiting-sync' }],
        }
      })
    } catch (reason) {
      setMessagesByCart(previous => ({
        ...previous,
        [targetCartId]: (previous[targetCartId] ?? []).map(message =>
          message.messageid === temporaryId
            ? { ...message, localStatus: 'failed', failureReason: reason.message }
            : message
        ),
      }))
    }
  }

  function retryMessage(message) {
    const targetCartId = message.cartid
    if (targetCartId !== selectedId || !canSend) return
    setMessagesByCart(previous => ({
      ...previous,
      [targetCartId]: (previous[targetCartId] ?? []).filter(
        item => item.messageid !== message.messageid
      ),
    }))
    sendMessage(message.messagetext)
  }

  async function saveMessageEdit(event) {
    event.preventDefault()
    if (!editingMessage) return
    const { cartId: targetCartId, messageid } = editingMessage
    if (messageMutationInFlight.current[targetCartId]) return
    const text = editingMessage.text.trim()
    if (!text) return
    messageMutationInFlight.current[targetCartId] = messageid
    setMessageMutations(previous => ({ ...previous, [targetCartId]: messageid }))
    try {
      const updated = await updateCartMessage(messageid, text)
      setMessagesByCart(previous => ({
        ...previous,
        [targetCartId]: (previous[targetCartId] ?? []).map(item =>
          item.messageid === messageid ? updated : item
        ),
      }))
      setEditingMessage(null)
    } catch (reason) {
      if (selectedId === targetCartId) setChatError(reason.message)
    } finally {
      delete messageMutationInFlight.current[targetCartId]
      setMessageMutations(previous => ({ ...previous, [targetCartId]: null }))
    }
  }

  async function removeMessage(message) {
    const targetCartId = message.cartid
    if (messageMutationInFlight.current[targetCartId] || !window.confirm('Delete this message?')) return
    messageMutationInFlight.current[targetCartId] = message.messageid
    setMessageMutations(previous => ({ ...previous, [targetCartId]: message.messageid }))
    try {
      await deleteCartMessage(message.messageid)
      setMessagesByCart(previous => ({
        ...previous,
        [targetCartId]: (previous[targetCartId] ?? []).filter(item => item.messageid !== message.messageid),
      }))
    } catch (reason) {
      if (selectedId === targetCartId) setChatError(reason.message)
    } finally {
      delete messageMutationInFlight.current[targetCartId]
      setMessageMutations(previous => ({ ...previous, [targetCartId]: null }))
    }
  }

  const memberIds = new Set([cart?.owneruserid, ...members.map(member => member.userid)].filter(Boolean))
  const listMembers = [...memberIds].map(id => {
    const own = id === profile?.userid
    return {
      id, own,
      name: own ? profile.name || 'You' : names[id] || `User ${id}`,
      host: id === cart?.owneruserid,
      contribution: members.find(member => member.userid === id),
    }
  })
  const owner = cart?.relationship === 'owner'
  const isActiveParticipant = myParticipation?.status === 'Active'
  const isHistorical = Boolean(cart && (
    isFinal(cart) || cartExpired(cart) || (cart.relationship === 'participant' && !isActiveParticipant)
  ))
  const canCloseCart = owner && cart.status === 'Active' && !cartExpired(cart)
  const canCompleteCart = owner && (cart.status === 'Closed' || (cart.status === 'Active' && cartExpired(cart)))
  const canCancelCart = owner && ['Active', 'Closed'].includes(cart.status)
  const canDeleteCart = owner && ['Active', 'Closed'].includes(cart.status) && !cartExpired(cart)
  const canLeaveCart = isActiveParticipant && acceptingMembers
  const canRejoinCart = !owner && acceptingMembers && myParticipation?.status === 'Inactive'
  const canJoinCart = !owner && acceptingMembers && !myParticipation

  return (
    <div className="dashboard-page messaging-page">
      <header id="banner">
        <AppHomeLink label="CoCart home">
          <ShoppingBasket className="brand-icon" size={32} aria-hidden="true" />
          <span id="logo-title">Co-Cart</span>
        </AppHomeLink>
        <nav id="center-banner-part" aria-label="Main navigation">
          <Link className="banner-button" to="/dashboard">Browse Carts</Link>
          <Link className="banner-button" to="/create">Start a Cart</Link>
          <Link className="banner-button" to="/messages" aria-current="page">My Carts</Link>
        </nav>
        <div id="right-banner-part"><span className="pill">{profile?.name || 'CoCart'}</span></div>
      </header>
      <main>
        {cart && <section className="cart-cell order-summary">
          <div>
            <span className={`badge status-${cart.status.toLowerCase()}`}>{cartExpired(cart) && cart.status === 'Active' ? 'Expired · History' : cart.status}</span> <span className="badge group-badge">Cart #{cart.cartid}</span>
            <h1>Cart #{cart.cartid} · {cart.location || 'Pickup location not specified'}</h1>
            <p className="cart-deadline">Deadline: {formatDeadline(cart.deadline)}</p>
            {cart.relationship && <p>{cart.relationship === 'owner' ? 'You own this cart.' : myParticipation?.status === 'Active' ? 'You are an active participant.' : 'Your participation is inactive; this cart remains in your history.'}</p>}
          </div>
        </section>}
        <div className="messaging-layout">
          <aside className="cart-cell conversation-list" aria-labelledby="chats-title">
            <div className="details-row"><h2 id="chats-title">My Carts</h2><span className="badge">{carts.length} Carts</span></div>
            {loadingCarts && <p role="status">Loading carts…</p>}
            {error && <p role="alert">{error}</p>}
            {!loadingCarts && !error && carts.length === 0 && <p>You haven’t joined or created any carts yet.</p>}
            <ul>
              {carts.map(conversation => (
                <li key={conversation.cartid}>
                  <button type="button" className="conversation-button" aria-current={conversation.cartid === selectedId ? 'true' : undefined} onClick={() => navigate(`/messages/${conversation.cartid}`)}>
                    <strong>Cart #{conversation.cartid}</strong>
                    <span>{conversation.location || 'Pickup location not specified'}</span>
                    <small>{conversation.status === 'Active' && cartExpired(conversation) ? 'Expired · History' : conversation.status} · {conversation.relationship === 'owner' || conversation.my_participation?.status === 'Active' ? 'Conversation available' : 'History only'}</small>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          {cart && <div className="cart-details">
            {currentAction.error && <p role="alert">{currentAction.error}</p>}
            {currentAction.success && <p role="status">{currentAction.success}</p>}
            <section className="cart-cell lifecycle-controls" aria-label="Cart actions">
              <div className="lifecycle-intro"><strong>Cart controls</strong><p>{owner
                ? 'As the owner, you can manage this cart’s lifecycle.'
                : acceptingMembers
                  ? 'Manage your participation while this cart is accepting members.'
                  : 'This cart is read-only for your account.'}</p></div>
              {canJoinCart && <button type="button" className="join-button" onClick={() => setJoinCart(cart)}>Join cart</button>}
              {canRejoinCart && <button type="button" className="join-button" onClick={() => setJoinCart(cart)}>Rejoin cart</button>}
              {canLeaveCart && <button type="button" disabled={currentAction.pending} onClick={leaveSelectedCart}>{currentAction.pending ? 'Leaving…' : 'Leave cart'}</button>}
              {canCloseCart && <button type="button" disabled={currentAction.pending} onClick={() => changeCartStatus('Closed')}>{currentAction.pending ? 'Updating…' : 'Close cart'}</button>}
              {canCompleteCart && <button type="button" disabled={currentAction.pending} onClick={() => changeCartStatus('Completed')}>{currentAction.pending ? 'Updating…' : 'Mark completed'}</button>}
              {canCancelCart && <button type="button" disabled={currentAction.pending} onClick={() => changeCartStatus('Canceled')}>{currentAction.pending ? 'Updating…' : 'Cancel cart'}</button>}
              {canDeleteCart && <button type="button" disabled={currentAction.pending} onClick={removeOrCancelCart}>{currentAction.pending ? 'Removing…' : 'Delete cart if eligible'}</button>}
              {isHistorical && <span className="badge">History</span>}
              {cartExpired(cart) && cart.status === 'Active' && <p className="lifecycle-note">The deadline has passed. Contributions and new members are disabled; eligible owner actions remain available.</p>}
            </section>
            <section className="cart-cell cart-progress" aria-labelledby="progress-title">
                {myParticipant && (
                  <form className="contribution-form" onSubmit={saveContribution}>
                    <label htmlFor="contribution-amount">
                      Your contribution
                    </label>
                    <div className="contribution-controls">
                      <input
                        id="contribution-amount"
                        type="number"
                        min="0.01"
                        max="99999999.99"
                        step="0.01"
                        required
                        value={contribution}
                        onBlur={() => {
                          const amount = Number(contribution)
                          if (
                            contribution.trim() !== '' &&
                            Number.isFinite(amount) &&
                            amount >= 0
                          ) {
                            setContribution(amount.toFixed(2))
                          }
                        }}
                        onChange={event => {
                          setContribution(event.target.value)
                          setContributionResults(previous => ({ ...previous, [selectedId]: {} }))
                        }}
                        disabled={savingContribution || payment?.pending || !isOpen(cart)}
                      />

                      <button
                        className="join-button"
                        type="submit"
                        disabled={savingContribution || payment?.pending || !isOpen(cart)}
                      >
                        {savingContribution ? 'Saving…' : 'Save contribution'}
                      </button>
                    </div>
                    {contributionError && (
                      <p role="alert">{contributionError}</p>
                    )}
                    {contributionSuccess && (
                      <p role="status">{contributionSuccess}</p>
                    )}
                    {!isOpen(cart) && (
                      <p>Contributions cannot be changed after the cart closes.</p>
                    )}
                  </form>
                )}
              <div className="details-row"><h2 id="progress-title">Group Cart Progress</h2><strong>{percentage}% of goal</strong></div>
              <div className="progress-track" role="progressbar" aria-label="Group cart delivery minimum" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(percentage, 100))} aria-valuetext={`${percentage}% of goal`}>
                <div className="progress-fill" style={{ width: `${Math.max(0, Math.min(percentage, 100))}%` }} />
              </div>
              <div className="details-row"><div><strong className="cart-total">${Number(cart.currentamount).toFixed(2)}</strong><p>Contributions toward ${Number(cart.minimumamount).toFixed(2)} minimum</p><p className="minimum-remaining">${Math.max(0, Number(cart.minimumamount) - Number(cart.currentamount)).toFixed(2)} remaining</p></div></div>
            </section>
            {canViewRoster ? <section className="cart-cell" aria-labelledby="members-title">
              <div className="details-row"><h2 id="members-title">Who's in this cart</h2><span className="badge">{listMembers.length} neighbors</span></div>
              {currentRoster?.error && <p role="alert">{currentRoster.error}</p>}
              <ul className="cart-members">
                {listMembers.map(member => <li className="status-cell" key={member.id}>
                  <span className="other-account-initials avatar" aria-hidden="true">{initialsFor(member.name)}</span>
                  <div className="member-details">
                    <div>
                      <strong>{member.name}{member.own ? ' (You)' : ''}</strong>
                      {member.host && <> <span className="badge group-badge">Host</span></>}
                    </div>
                    {member.contribution && <p>
                      {typeof member.contribution.paymentconfirmed === 'boolean' ? (
                        <span className={`badge${member.contribution.paymentconfirmed ? '' : ' pending-payment'}`} role={member.own ? 'status' : undefined}>
                          {member.contribution.paymentconfirmed ? 'Payment confirmed' : 'Payment not confirmed'}
                        </span>
                      ) : <span>Payment status unavailable</span>}
                    </p>}
                    {member.own && canSend && member.contribution?.paymentconfirmed === false && (
                      <button className="join-button confirm-payment" type="button" disabled={payment?.pending || savingContribution} onClick={confirmPayment}>
                        {payment?.pending ? 'Confirming…' : 'Confirm Payment'}
                      </button>
                    )}
                    {member.own && payment?.error && !member.contribution?.paymentconfirmed && <p role="alert">{payment.error}</p>}
                  </div>
                </li>)}
              </ul>
            </section> : <section className="cart-cell" aria-label="Historical membership"><h2>Cart history</h2><p>You can review this cart’s status and pickup details. Its conversation and participant roster are available only to current members.</p></section>}
            <section className="cart-cell pickup-details" aria-labelledby="pickup-title">
              <div className="details-row"><h2 id="pickup-title"><MapPin size={16} aria-hidden="true" />Meetup Hand-off Location</h2></div>
              <strong>Common Pickup Spot: {cart.location || 'Not specified'}</strong>
            </section>
          </div>}
          <section className="cart-cell group-chat" aria-labelledby="chat-title">
            <div className="details-row chat-heading"><div>
              <h2 id="chat-title">{cart ? `Cart #${cart.cartid} Group Chat` : 'Select a cart conversation'}</h2>
              {cart && canViewConversation && <p>{listMembers.length} participants · {cartExpired(cart) && cart.status === 'Active' ? 'Expired · history available' : cart.status}</p>}
            </div></div>
            {cart && !canViewConversation && <p>This is a historical cart. Only active participants can access its conversation.</p>}
            {!loadingCarts && routeId && (!validId || !cart) && !error && <p role="alert">This cart conversation is not available to your account.</p>}
            {chatError && <p role="alert">{chatError}</p>}
            {cart && canViewConversation && loadingChat && <p className="chat-loading" role="status">Loading conversation…</p>}
            {cart && canViewConversation && currentPage.hasMore && <button type="button" className="load-older-messages" onClick={loadOlderMessages} disabled={currentPage.loadingOlder}>{currentPage.loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}</button>}
              <div className="message-list" role="log" aria-labelledby="chat-title" tabIndex={0} ref={messageList} onScroll={event => {
                const element = event.currentTarget
                wasNearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
              }}>
              {cart && canViewConversation && !loadingChat && !chatError && messages.length === 0 && <p>No messages yet. Say hello to your cart!</p>}
              {cart && canViewConversation && messages.map(message => {
                const own = message.userid === profile?.userid
                const name = own ? 'You' : names[message.userid] || `User ${message.userid}`
                return <div className={`chat-message${own ? ' own-message' : ''}`} key={message.messageid}>
                  <span className="other-account-initials avatar" aria-hidden="true">{initialsFor(name)}</span>
                  <div className="message-content">
                    <small className="message-meta"><strong>{name}</strong> {formatTime(message.timestamp)}</small>
                    {editingMessage?.cartId === selectedId && editingMessage.messageid === message.messageid ? (
                      <form className="message-edit-form" onSubmit={saveMessageEdit}>
                        <input aria-label="Edit message" maxLength={2000} value={editingMessage.text}
                          onChange={event => setEditingMessage(previous => ({ ...previous, text: event.target.value }))} />
                        <button type="submit" disabled={!editingMessage.text.trim() || messageMutations[selectedId] === message.messageid}>Save</button>
                        <button type="button" onClick={() => setEditingMessage(null)}>Cancel</button>
                      </form>
                    ) : <p className="message-bubble">{message.messagetext}</p>}
                    {own && canSend && !message.localStatus && <div className="message-actions">
                      <button type="button" disabled={Boolean(messageMutations[selectedId])} onClick={() => setEditingMessage({ cartId: selectedId, messageid: message.messageid, text: message.messagetext })}>Edit</button>
                      <button type="button" disabled={Boolean(messageMutations[selectedId])} onClick={() => removeMessage(message)}>Delete</button>
                    </div>}
                    {message.localStatus === 'pending' && <small className="message-send-state" role="status">Sending…</small>}
                    {message.localStatus === 'awaiting-sync' && <small className="message-send-state" role="status">Sent · syncing</small>}
                    {message.localStatus === 'failed' && <small role="alert">
                      Not sent: {message.failureReason || 'Request failed.'}{' '}
                      <button type="button" onClick={() => retryMessage(message)}>Retry</button>
                    </small>}
                  </div>
                </div>
              })}
            </div>
            {cart && canSend && <>
              <div className="quick-replies"><small>Quick:</small>
                {['Heading down now', "I'm in the lobby"].map(reply => <button className="filter-button" key={reply} type="button" disabled={loadingChat} onClick={() => sendMessage(reply)}>{reply}</button>)}
              </div>
              <form className="composer" onSubmit={event => { event.preventDefault(); sendMessage(draft, true) }}>
                <input aria-label="Message" placeholder={`Message Cart #${cart.cartid}…`} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} />
                <button className="join-button" type="submit" disabled={!draft.trim() || loadingChat}>Send <Send size={16} aria-hidden="true" /></button>
              </form>
            </>}
            {cart && canViewConversation && !canSend && <p>This {cart.status.toLowerCase()} cart is read-only. Previous messages remain available.</p>}
          </section>
        </div>
      </main>
      <footer>Co-Cart · Neighborhood group order cart</footer>
      {joinCart && <JoinCartDialog cart={toCard(joinCart)} onClose={() => setJoinCart(null)} onJoined={onJoined} />}
    </div>
  )
}

export default MessagingPage
