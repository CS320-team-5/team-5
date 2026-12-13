import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { MapPin, Send } from 'lucide-react'
import {
  confirmCartPayment, getCartMembers, getMyMessageCarts,
  getMyProfile, getPublicUser, sendCartMessage, updateMyContribution,
  updateCartMessage, deleteCartMessage, getCartMessagePage, leaveCart, cancelCart,
} from '../services/message'
import {compareMessages, messageCursor, readMessageWindow,} from '../services/messageWindow'
import '../styles/dashboard.css'
import '../styles/messaging.css'
import Banner from '../components/Banner'
import CartActionDialog from '../components/CartActionDialog'

const initialsFor = (name) => (name || '?').split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase()
const formatTime = (timestamp) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const isOpen = (cart) => cart?.status === 'Active' && Date.parse(cart.deadline) > Date.now()
const canMessage = (cart) => ['Active', 'Closed'].includes(cart?.status)
const noMembers = []
const getCartTitle = cart => cart.title?.trim() || `Cart #${cart.cartid}`
const getCartStatus = cart => cart.status === 'Active' && !isOpen(cart) ? 'Expired' : cart.status
const getCartRank = cart => {
  if (isOpen(cart)) return 0
  if (['Active', 'Closed'].includes(cart.status)) return 1
  if (cart.status === 'Completed') return 2
  if (cart.status === 'Canceled') return 3
  return 4
}

function MessagingPage() {
  const { cartId: routeId } = useParams()
  const navigate = useNavigate()
  const selectedId = routeId ? Number(routeId) : null
  const validId = selectedId != null && Number.isSafeInteger(selectedId) && selectedId > 0
  const [carts, setCarts] = useState([])
  const [profile, setProfile] = useState(null)
  const [roster, setRoster] = useState(null)
  const [payment, setPayment] = useState(null)
  // Chat data is keyed by cart so responses for cart A cannot appear in cart B.
  const [messagesByCart, setMessagesByCart] = useState({})
  const [messagePages, setMessagePages] = useState({})
  const messageStarts = useRef({})
  const historyScroll = useRef(null)
  const messageReads = useRef({})
  const suppressAutoScroll = useRef(false)
  const [editingMessage, setEditingMessage] = useState(null)
  const [messageBusy, setMessageBusy] = useState({})
  const [messageErrors, setMessageErrors] = useState({})
  const messageMutations = useRef({})
  const messageVersions = useRef({})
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
  const cart = carts.find(item => item.cartid === selectedId)
  const cartId = cart?.cartid
  const currentRoster = roster?.cartId === cartId ? roster : null
  const members = currentRoster?.members ?? noMembers
  const ownContribution = members.find(member => member.userid === profile?.userid)
  const draft = drafts[selectedId] ?? ''
  const messages = messagesByCart[selectedId] ?? []
  const currentPage = messagePages[selectedId] ?? {}
  const canSend = canMessage(cart)
  const percentage = cart?.minimumamount ? Math.round(Number(cart.currentamount) / Number(cart.minimumamount) * 100) : 0
  const [contribution, setContribution] = useState('')
  const [editingContributionCartId, setEditingContributionCartId] = useState(null)
  const editingContribution = editingContributionCartId === selectedId
  useEffect(() => {
    setEditingContributionCartId(null)
  }, [selectedId])
  const [savingContributions, setSavingContributions] = useState([])
  const [contributionResults, setContributionResults] = useState({})
  const savingContribution = savingContributions.includes(selectedId)
  const contributionError = contributionResults[selectedId]?.error ?? ''
  const contributionSuccess = contributionResults[selectedId]?.success ?? ''
  const myParticipant = members.find(
    member =>
      member.cartid === selectedId &&
      member.userid === profile?.userid &&
      member.status === 'Active'
  )
  const [cartAction, setCartAction] = useState(null)
  const [cartConfirmation, setCartConfirmation] = useState(null)
  useEffect(() => {setCartConfirmation(null)}, [selectedId])
  const cartActionLock = useRef(false)
  const selectedCartRef = useRef(selectedId)
  selectedCartRef.current = selectedId
  const isOwner = Boolean(
    cart && profile && cart.owneruserid === profile.userid
  )
  const cartActionBusy = cartAction?.pending === true
  useEffect(() => {
    setContribution(myParticipant ? String(myParticipant.amountcontributed) : '')
  }, [selectedId, myParticipant?.amountcontributed])
  useEffect(() => {
    let active = true
    Promise.all([getMyProfile(), getMyMessageCarts()]).then(([user, result]) => {
      if (!active) return
      setProfile(user)
      setNames({ [user.userid]: user.name || 'You' })
      setCarts(result)
    }).catch(reason => { if (active) setError(reason.message) })
      .finally(() => { if (active) setLoadingCarts(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (loadingCarts) return
    let active = true
    let reading = false
    const refreshCarts = async () => {
      if (reading || cartActionLock.current) return
      reading = true
      const requestId = ++cartRequestId.current
      try {
        const latest = await getMyMessageCarts()
        if (active && requestId === cartRequestId.current) {
          setCarts(latest)
          setError('')
        }
      } catch (reason) {
        if (active && requestId === cartRequestId.current) setError(reason.message)
      } finally { reading = false }
    }
    const interval = window.setInterval(refreshCarts, 15000)
    return () => { active = false; window.clearInterval(interval) }
  }, [loadingCarts])

  useEffect(() => {
    setChatError('')
    if (!validId || loadingCarts || cartId == null) return
    let active = true
    setLoadingChat(true)
    const refresh = async () => {
      if (
        messageReads.current[selectedId] ||
        messageMutations.current[selectedId]
      ) return
      messageReads.current[selectedId] = true
      const versionAtStart = messageVersions.current[selectedId] ?? 0
      const isCurrent = () =>
        active &&
        versionAtStart === (messageVersions.current[selectedId] ?? 0)
      try {
        const result = await readMessageWindow(
          cursor => getCartMessagePage(selectedId, cursor),
          messageStarts.current[selectedId],
          isCurrent,
        )
        if (isCurrent()) {
          if (!messageStarts.current[selectedId] && result.items.length) {
            messageStarts.current[selectedId] =
              messageCursor(result.items[0])
          }
          setMessagesByCart(previous => {
            const existing = previous[selectedId] ?? []
            const receivedIds = new Set(
              result.items.map(message => message.messageid)
            )
            const local = existing.filter(message =>
              message.localStatus === 'pending' ||
              message.localStatus === 'failed' ||
              (
                message.localStatus === 'awaiting-sync' &&
                !receivedIds.has(message.messageid)
              )
            )
            return {
              ...previous,
              [selectedId]: [...result.items, ...local],
            }
          })

          setMessagePages(previous => ({
            ...previous,
            [selectedId]: { nextCursor: result.nextCursor },
          }))

          setChatError('')
        }
      } catch (error) {
        if (isCurrent()) setChatError(error.message)
      } finally {
        delete messageReads.current[selectedId]
        if (active) setLoadingChat(false)
      }
    }
    let readingMembers = false
    async function refreshMembers() {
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
      refresh()
      refreshMembers()
    }
    refreshCart()
    const interval = window.setInterval(refreshCart, 5000)
    return () => { active = false; window.clearInterval(interval) }
  }, [selectedId, validId, loadingCarts, cartId])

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
    if (!suppressAutoScroll.current && messageList.current && (selectionChanged || scrollAfterSend.current || (added && wasNearBottom.current))) {
      messageList.current.scrollTop = messageList.current.scrollHeight
      wasNearBottom.current = true
    }
    scrollAfterSend.current = false
    suppressAutoScroll.current = false
  }, [messages, selectedId])
  async function saveContribution(event) {
    event.preventDefault()
    if (!myParticipant || !isOpen(cart) || savingContribution || cartActionLock.current) return
    const amount = contribution.trim()
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setContributionResults(previous => ({
        ...previous,
        [selectedId]: { error: 'Enter an amount greater than zero with no more than two decimal places.' },
      }))
      return
    }
    const targetCartId = selectedId
    setSavingContributions(previous => [...new Set([...previous, targetCartId])])
    setContributionResults(previous => ({ ...previous, [targetCartId]: {} }))
    try {
      const saved = await updateMyContribution(
        targetCartId,
        Number(amount).toFixed(2)
      )
      setEditingContributionCartId(previous => previous === targetCartId ? null : previous)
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
      try {
        const requestId = ++cartRequestId.current
        const updatedCarts = await getMyMessageCarts()
        if (requestId === cartRequestId.current) setCarts(updatedCarts)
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
      setSavingContributions(previous => previous.filter(id => id !== targetCartId))
    }
  }
  function setDraft(text) { setDrafts(previous => ({ ...previous, [selectedId]: text })) }

  async function confirmPayment() {
    if (ownContribution?.paymentconfirmed !== false || payment?.pending || !canMessage(cart)) return
    setPayment({ cartId, pending: true })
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
      setPayment(null)
    } catch (reason) {
      setPayment({ cartId, error: reason.message })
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
  async function changeMessage(message, text = null) {
    const targetCartId = message.cartid
    if (
      !canSend ||
      message.userid !== profile?.userid ||
      targetCartId !== selectedId ||
      messageMutations.current[targetCartId]
    ) return
    if (text !== null && !text.trim()) return
    if (text === null && !window.confirm('Delete this message?')) return
    messageMutations.current[targetCartId] = true
    messageVersions.current[targetCartId] =
      (messageVersions.current[targetCartId] ?? 0) + 1

    setMessageBusy(previous => ({ ...previous, [targetCartId]: true }))
    setMessageErrors(previous => ({ ...previous, [targetCartId]: '' }))

    try {
      const updated = text === null
        ? await deleteCartMessage(message.messageid)
        : await updateCartMessage(message.messageid, text)
      setMessagesByCart(previous => ({
        ...previous,
        [targetCartId]: text === null
          ? (previous[targetCartId] ?? []).filter(
              item => item.messageid !== message.messageid
            )
          : (previous[targetCartId] ?? []).map(
              item => item.messageid === message.messageid ? updated : item
            ),
      }))
      setEditingMessage(previous =>
        previous?.cartid === targetCartId &&
        previous.messageid === message.messageid
          ? null
          : previous
      )
    } catch (error) {
      setMessageErrors(previous => ({
        ...previous,
        [targetCartId]: error.message || 'Could not change this message.',
      }))
    } finally {
      messageVersions.current[targetCartId] =
        (messageVersions.current[targetCartId] ?? 0) + 1

      delete messageMutations.current[targetCartId]
      setMessageBusy(previous => ({ ...previous, [targetCartId]: false }))
    }
  }
  async function loadOlderMessages() {
    const targetCartId = selectedId
    const cursor = currentPage.nextCursor
    if (
      !cursor ||
      messageReads.current[targetCartId] ||
      messageMutations.current[targetCartId]
    ) return
    messageReads.current[targetCartId] = true
    const versionAtStart = messageVersions.current[targetCartId] ?? 0
    setMessagePages(previous => ({
      ...previous,
      [targetCartId]: { ...previous[targetCartId], loading: true },
    }))
    setMessageErrors(previous => ({ ...previous, [targetCartId]: '' }))
    try {
      const page = await getCartMessagePage(targetCartId, cursor)
      if (
        versionAtStart !== (messageVersions.current[targetCartId] ?? 0)
      ) return
      const list = messageList.current
      if (list?.dataset.cartId === String(targetCartId)) {
        suppressAutoScroll.current = true
        historyScroll.current = {
          cartId: targetCartId,
          height: list.scrollHeight,
          top: list.scrollTop,
        }
      }
      if (page.items.length) {
        messageStarts.current[targetCartId] =
          messageCursor(page.items[0])
      }
      setMessagesByCart(previous => {
        const byId = new Map(
          [...page.items, ...(previous[targetCartId] ?? [])]
            .map(message => [String(message.messageid), message])
        )
        return {
          ...previous,
          [targetCartId]: [...byId.values()].sort(compareMessages),
        }
      })

      setMessagePages(previous => ({
        ...previous,
        [targetCartId]: { nextCursor: page.next_cursor },
      }))
    } catch (error) {
      setMessageErrors(previous => ({
        ...previous,
        [targetCartId]: error.message || 'Could not load earlier messages.',
      }))
    } finally {
      delete messageReads.current[targetCartId]

      setMessagePages(previous => ({
        ...previous,
        [targetCartId]: { ...previous[targetCartId], loading: false },
      }))
    }
  }
  useLayoutEffect(() => {
    const snapshot = historyScroll.current
    const list = messageList.current
    if (snapshot && snapshot.cartId === selectedId && list) {
      list.scrollTop =
        snapshot.top + list.scrollHeight - snapshot.height
    }
    historyScroll.current = null
  }, [messages, selectedId])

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

  async function handleLeaveCart(confirmedCartId = null) {
    if (
      !cart ||
      !myParticipant ||
      isOwner ||
      !isOpen(cart) ||
      cartActionLock.current
    ) return
    if (confirmedCartId !== cart.cartid) {
      setCartAction(null)
      setCartConfirmation({
        cartId: cart.cartid,
        kind: 'leave',
        title: getCartTitle(cart),
      })
      return
    }
    const targetCartId = cart.cartid
    cartActionLock.current = true
    cartRequestId.current += 1
    participantMutationVersion.current[targetCartId] =
      (participantMutationVersion.current[targetCartId] ?? 0) + 1
    setCartAction({
      cartId: targetCartId,
      pending: true,
      error: '',
    })
    try {
      await leaveCart(targetCartId)
      setCartConfirmation(previous =>
        previous?.cartId === targetCartId ? null : previous
      )
      // Older refreshes must not restore the cart after leaving.
      cartRequestId.current += 1
      participantMutationVersion.current[targetCartId] =
        (participantMutationVersion.current[targetCartId] ?? 0) + 1
      setCarts(previous =>
        previous.filter(item => item.cartid !== targetCartId)
      )
      if (selectedCartRef.current === targetCartId) {
        navigate('/messages', { replace: true })
      }
    } catch (reason) {
      setCartAction({
        cartId: targetCartId,
        pending: false,
        error: reason.message || 'Could not leave the cart.',
      })
    } finally {
      cartActionLock.current = false
      setCartAction(previous =>
        previous?.cartId === targetCartId
          ? { ...previous, pending: false }
          : previous
      )
    }
  }
  async function handleCancelCart(confirmedCartId = null) {
    if (!cart ||!isOwner || !['Active', 'Closed'].includes(cart.status) || savingContribution || cartActionLock.current) return
    if (confirmedCartId !== cart.cartid) {
      setCartAction(null)
      setCartConfirmation({
        cartId: cart.cartid,
        kind: 'cancel',
        title: getCartTitle(cart),
      })
      return
    }
    const targetCartId = cart.cartid
    cartActionLock.current = true
    cartRequestId.current += 1
    setCartAction({
      cartId: targetCartId,
      pending: true,
      error: '',
    })
    try {
      const updated = await cancelCart(targetCartId)
      setCartConfirmation(previous =>
        previous?.cartId === targetCartId ? null : previous
      )
      cartRequestId.current += 1
      setCarts(previous =>
        previous.map(item =>
          item.cartid === targetCartId ? updated : item
        )
      )
    } catch (reason) {
      setCartAction({
        cartId: targetCartId,
        pending: false,
        error: reason.message || 'Could not cancel the cart.',
      })
    } finally {
      cartActionLock.current = false
      setCartAction(previous =>
        previous?.cartId === targetCartId
          ? { ...previous, pending: false }
          : previous
      )
    }
  }
  const rankedCarts = [...carts].sort((a, b) => {
    const rankDifference = getCartRank(a) - getCartRank(b)
    if (rankDifference) return rankDifference

    const aDeadline = Date.parse(a.deadline) || 0
    const bDeadline = Date.parse(b.deadline) || 0

    const deadlineDifference = getCartRank(a) === 0
      ? aDeadline - bDeadline
      : bDeadline - aDeadline

    return deadlineDifference || a.cartid - b.cartid
  })
  return (
    <div className="dashboard-page messaging-page">
      <Banner />
      <main>
        <div className="messaging-layout">
          <aside className="cart-cell conversation-list" aria-labelledby="chats-title">
            <div className="details-row"><h2 id="chats-title">My Carts</h2><span className="badge">{carts.length} Carts</span></div>
            {loadingCarts && <p role="status">Loading carts…</p>}
            {error && <p role="alert">{error}</p>}
            {!loadingCarts && !error && carts.length === 0 && <p>You haven’t joined or created any carts yet.</p>}
            <ul>
              {rankedCarts.map(conversation => (
                <li key={conversation.cartid}>
                  <button type="button" className="conversation-button" aria-current={conversation.cartid === selectedId ? 'true' : undefined} onClick={() => navigate(`/messages/${conversation.cartid}`)}>
                    <strong>{getCartTitle(conversation)}</strong>
                    <span>{conversation.location || 'Pickup location not specified'} · {getCartStatus(conversation)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          {cart && <div className="cart-details">
            <section className="cart-cell cart-progress" aria-labelledby="progress-title">
                {myParticipant && (
                  <div className="contribution-panel">
                    <div className="contribution-summary">
                      <div>
                        <span>Your contribution</span>
                        <strong>
                          ${Number(myParticipant.amountcontributed).toFixed(2)}
                        </strong>
                      </div>
                      {isOpen(cart) && !editingContribution && (
                        <button
                          className="contribution-edit-button"
                          type="button"
                          disabled={savingContribution || cartActionBusy}
                          onClick={() => {
                            setContribution(String(myParticipant.amountcontributed))
                            setContributionResults(previous => ({
                              ...previous,
                              [selectedId]: {},
                            }))
                            setEditingContributionCartId(selectedId)
                          }}
                        >
                          Edit contribution
                        </button>
                      )}
                    </div>
                    {editingContribution && isOpen(cart) && (
                      <form className="contribution-form" onSubmit={saveContribution}>
                        <label htmlFor="contribution-amount">Your contribution</label>
                        <div className="contribution-controls">
                          <input
                            id="contribution-amount"
                            type="number"
                            min="0.01"
                            max="99999999.99"
                            step="0.01"
                            required
                            autoFocus
                            value={contribution}
                            onChange={event => setContribution(event.target.value)}
                            disabled={savingContribution || cartActionBusy}
                          />
                          <button
                            className="join-button"
                            type="submit"
                            disabled={savingContribution || cartActionBusy}
                          >
                            {savingContribution ? 'Saving...' : 'Save contribution'}
                          </button>
                          <button
                            className="contribution-edit-button"
                            type="button"
                            disabled={savingContribution || cartActionBusy}
                            onClick={() => {
                              setContribution(String(myParticipant.amountcontributed))
                              setEditingContributionCartId(null)
                              setContributionResults(previous => ({
                                ...previous,
                                [selectedId]: {},
                              }))
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                    {contributionError && <p role="alert">{contributionError}</p>}
                    {contributionSuccess && <p role="status">{contributionSuccess}</p>}
                  </div>
                )}
              <div className="details-row"><h2 id="progress-title">Group Cart Progress</h2><strong>{percentage}% of goal</strong></div>
              <div className="progress-track" role="progressbar" aria-label="Group cart delivery minimum" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(percentage, 100))} aria-valuetext={`${percentage}% of goal`}>
                <div className="progress-fill" style={{ width: `${Math.max(0, Math.min(percentage, 100))}%` }} />
              </div>
              <div className="details-row"><div><strong className="cart-total">${Number(cart.currentamount).toFixed(2)}</strong><p>Target: ${Number(cart.minimumamount).toFixed(2)} minimum</p></div></div>
            </section>
            <section className="cart-cell" aria-labelledby="members-title">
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
                          {member.contribution.paymentconfirmed ? 'Paid' : 'Pending'}
                        </span>
                      ) : <span>Payment status unavailable</span>}
                    </p>}
                    {member.own && canMessage(cart) && member.contribution?.paymentconfirmed === false && (
                      <button className="join-button confirm-payment" type="button" disabled={payment?.pending} onClick={confirmPayment}>
                        {payment?.pending && payment.cartId === cartId ? 'Confirming…' : 'Confirm Payment'}
                      </button>
                    )}
                    {member.own && payment?.cartId === cartId && payment.error && !member.contribution?.paymentconfirmed && <p role="alert">{payment.error}</p>}
                  </div>
                </li>)}
              </ul>
            </section>
            <section className="cart-cell pickup-details" aria-labelledby="pickup-title">
              <div className="details-row">
                <h2 id="pickup-title">
                  <MapPin size={16} aria-hidden="true" />
                  Meetup Hand-off Location
                </h2>
              </div>
              <strong>Common Pickup Spot: {cart.location || 'Not specified'}</strong>
            </section>
                {(
                  (isOwner && ['Active', 'Closed'].includes(cart.status)) ||
                  (!isOwner && myParticipant && isOpen(cart))
                ) && (
                  <div className="cart-management">
                    <button
                      className="leave-cart-button"
                      type="button"
                      disabled={cartActionBusy || savingContribution}
                      onClick={() => {
                        if (isOwner) {
                          void handleCancelCart()
                        } else {
                          void handleLeaveCart()
                        }
                      }}
                    >
                      {cartAction?.cartId === cart.cartid && cartAction.pending
                        ? isOwner ? 'Canceling...' : 'Leaving...'
                        : isOwner ? 'Cancel Cart' : 'Leave Cart'}
                    </button>
                    {cartAction?.cartId === cart.cartid && cartAction.error && (
                      <p role="alert">{cartAction.error}</p>
                    )}
                  </div>
                )}
                </div>}
          <section className="cart-cell group-chat" aria-labelledby="chat-title">
            <div className="details-row chat-heading"><div>
             <h2 id="chat-title">{cart ? `${getCartTitle(cart)} Group Chat`: 'Select a cart conversation'}</h2>
              {cart && <p>{listMembers.length} neighbors · {getCartStatus(cart)}</p>}
            </div></div>
            {!loadingCarts && routeId && (!validId || !cart) && !error && <p role="alert">This cart conversation is not available to your account.</p>}
            {chatError && <p role="alert">{chatError}</p>}
              {messageErrors[selectedId] && (
                  <p role="alert">{messageErrors[selectedId]}</p>)}
                  {cart && currentPage.nextCursor && (
                    <button
                      className="load-older-messages"
                      type="button"
                      disabled={currentPage.loading || messageBusy[selectedId]}
                      onClick={loadOlderMessages}
                    >
                      {currentPage.loading
                        ? 'Loading earlier messages…'
                        : 'Load earlier messages'}
                    </button>
                  )}
              <div className="message-list" role="log" aria-labelledby="chat-title" tabIndex={0} data-cart-id={selectedId} ref={messageList} onScroll={event => {
                const element = event.currentTarget
                wasNearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
              }}>
              {cart && !loadingChat && !chatError && messages.length === 0 && <p>No messages yet. Say hello to your cart!</p>}
              {cart && messages.map(message => {
                const own = message.userid === profile?.userid
                const name = own ? 'You' : names[message.userid] || `User ${message.userid}`
                return <div className={`chat-message${own ? ' own-message' : ''}`} key={message.messageid}>
                  <span className="other-account-initials avatar" aria-hidden="true">{initialsFor(name)}</span>
                  <div className="message-content">
                    <small className="message-meta"><strong>{name}</strong> {formatTime(message.timestamp)}</small>
                    {editingMessage?.cartid === selectedId &&
                      editingMessage.messageid === message.messageid ? (
                        <form className="message-edit-form" onSubmit={event => {
                          event.preventDefault()
                          void changeMessage(message, editingMessage.text)
                        }}>
                          <input
                            aria-label="Edit message"
                            maxLength={2000}
                            required
                            value={editingMessage.text}
                            onChange={event => setEditingMessage(previous => ({
                              ...previous,
                              text: event.target.value,
                            }))}
                          />
                          <button
                            type="submit"
                            disabled={messageBusy[selectedId] || !editingMessage.text.trim()}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={messageBusy[selectedId]}
                            onClick={() => setEditingMessage(null)}
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <p className="message-bubble">{message.messagetext}</p>
                      )}
                      {own && canSend && !message.localStatus && (
                        <div className="message-actions">
                          <button
                            type="button"
                            disabled={messageBusy[selectedId]}
                            onClick={() => setEditingMessage({
                              ...message,
                              text: message.messagetext,
                            })}
                          >
                            Edit
                          </button>
                          <button
                            className="message-delete-button"
                            type="button"
                            disabled={messageBusy[selectedId]}
                            onClick={() => changeMessage(message)}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    {message.localStatus === 'pending' && <small>Sending…</small>}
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
                <input aria-label="Message" placeholder={`Message ${getCartTitle(cart)}...`} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} />
                <button className="join-button" type="submit" disabled={!draft.trim() || loadingChat}>Send <Send size={16} aria-hidden="true" /></button>
              </form>
            </>}
            {cart && !canSend && <p>This cart is closed. Previous messages remain available.</p>}
          </section>
        </div>
      </main>
      {cartConfirmation && (
        <CartActionDialog
          title={cartConfirmation.kind === 'cancel'
            ? 'Cancel this cart?'
            : 'Leave this cart?'}
          description={cartConfirmation.kind === 'cancel'
            ? `Canceling "${cartConfirmation.title}" stops contributions and new messages. The cart stays in history.`
            : `You will leave "${cartConfirmation.title}" and lose access to its group chat.`}
          confirmLabel={cartConfirmation.kind === 'cancel'
            ? 'Cancel Cart'
            : 'Leave Cart'}
          busy={
            cartAction?.cartId === cartConfirmation.cartId &&
            cartAction.pending
          }
          error={
            cartAction?.cartId === cartConfirmation.cartId
              ? cartAction.error
              : ''
          }
          onDismiss={() => {
            if (!cartActionLock.current) setCartConfirmation(null)
          }}
          onConfirm={() => {
            const { cartId, kind } = cartConfirmation

            if (selectedCartRef.current !== cartId) {
              setCartConfirmation(null)
              return
            }

            if (kind === 'cancel') {
              void handleCancelCart(cartId)
            } else {
              void handleLeaveCart(cartId)
            }
          }}
        />
      )}
      <footer>Co-Cart · Neighborhood group order cart</footer>
    </div>
  )
}

export default MessagingPage
