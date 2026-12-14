import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { MapPin, Pencil, Send } from 'lucide-react'
import {
  confirmCartPayment, getCartMembers, getMyMessageCarts, getMyProfile, getPublicUser,
  sendCartMessage, updateMyContribution, updateCartMessage, deleteCartMessage,
  getCartMessagePage, leaveCart, updateCartFields, transferCartOwner,
  kickCartParticipant,} from '../services/message'
import { createStoreTag, getStoreTags } from '../services/store'
import {compareMessages, messageCursor, readMessageWindow,} from '../services/messageWindow'
import '../styles/dashboard.css'
import '../styles/messaging.css'
import Banner from '../components/Banner'

const initialsFor = (name) => (name || '?').split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase()
const formatTime = (timestamp) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const formatDeadline = (timestamp) => new Date(timestamp).toLocaleString([], {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const isOpen = (cart) => cart?.status === 'Active' && Date.parse(cart.deadline) > Date.now()
const canMessage = (cart) => ['Active', 'Closed'].includes(cart?.status)
const noMembers = []
const getCartTitle = cart => cart.title?.trim() || `Cart #${cart.cartid}`
const getCartStatus = cart => cart.status === 'Active' && !isOpen(cart) ? 'Expired' : cart.status
function toLocalDateTime(timestamp) {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return ''

  const local = new Date(
    date.getTime() - date.getTimezoneOffset() * 60_000,
  )

  return local.toISOString().slice(0, 16)
}
function MessagingPage() {
  const { cartId: routeId } = useParams()
  const { search } = useLocation()
  const navigate = useNavigate()
  const [carts, setCarts] = useState([])
  const selectedId = routeId ? Number(routeId) : carts[0]?.cartid ?? null
  const showingMessages = Boolean(routeId) &&
    new URLSearchParams(search).get('view') !== 'details'
  const validId = selectedId != null && Number.isSafeInteger(selectedId) && selectedId > 0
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
  const isCartOwner = cart?.owneruserid === profile?.userid
  const closedCarts = carts.filter(item => !isOpen(item))
  const ownedCarts = carts.filter(
    item => item.owneruserid === profile?.userid && isOpen(item)
  )
  const joinedCarts = carts.filter(
    item => item.owneruserid !== profile?.userid && isOpen(item)
  )
  const cartId = cart?.cartid
  const currentRoster = roster?.cartId === cartId ? roster : null
  const members = currentRoster?.members ?? noMembers
  const hasOtherParticipants = members.some(
    member => member.userid !== cart?.owneruserid && member.status === 'Active'
  )
  const canChangeStore = isCartOwner && isOpen(cart) &&
    currentRoster !== null && !hasOtherParticipants
  const ownContribution = members.find(member => member.userid === profile?.userid)
  const draft = drafts[selectedId] ?? ''
  const messages = messagesByCart[selectedId] ?? []
  const currentPage = messagePages[selectedId] ?? {}
  const canSend = canMessage(cart)
  const percentage = cart?.minimumamount ? Math.round(Number(cart.currentamount) / Number(cart.minimumamount) * 100) : 0
  const [contribution, setContribution] = useState('')
  const [savingContributions, setSavingContributions] = useState([])
  const [contributionResults, setContributionResults] = useState({})
  const [editingCartField, setEditingCartField] = useState(null)
  const [editingCartId, setEditingCartId] = useState(null)
  const [cartFieldDraft, setCartFieldDraft] = useState('')
  const [savingCartField, setSavingCartField] = useState(false)
  const [cartFieldResult, setCartFieldResult] = useState({})
  const [storeTags, setStoreTags] = useState([])
  const [loadingStoreTags, setLoadingStoreTags] = useState(true)
  const [storeTagError, setStoreTagError] = useState('')
  const [newStoreTagName, setNewStoreTagName] = useState('')
  const [leavingCarts, setLeavingCarts] = useState([])
  const [leaveResults, setLeaveResults] = useState({})
  const [kickingParticipants, setKickingParticipants] = useState([])
  const [kickResults, setKickResults] = useState({})
  const savingContribution = savingContributions.includes(selectedId)
  const leavingCart = leavingCarts.includes(selectedId)
  const leaveError = leaveResults[selectedId]?.error ?? ''
  const contributionError = contributionResults[selectedId]?.error ?? ''
  const contributionSuccess = contributionResults[selectedId]?.success ?? ''
  const myParticipant = members.find(
    member =>
      member.cartid === selectedId &&
      member.userid === profile?.userid &&
      member.status === 'Active'
  )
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
    let active = true
    getStoreTags()
      .then(tags => { if (active) setStoreTags(tags) })
      .catch(reason => {
        if (active) setStoreTagError(reason.message || 'Could not load store tags.')
      })
      .finally(() => { if (active) setLoadingStoreTags(false) })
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
    if (!myParticipant || !isOpen(cart) || savingContribution || leavingCart) return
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

  async function kickParticipant(member) {
    if (!cart || !isCartOwner || !isOpen(cart) || member.own) return
    const targetCartId = cart.cartid
    if (!window.confirm(
      `Kick ${member.name} from this cart? Their contribution will be removed from the total collected.`
    )) return

    setKickingParticipants(previous => [...new Set([...previous, member.id])])
    setKickResults(previous => ({ ...previous, [targetCartId]: {} }))
    try {
      await kickCartParticipant(targetCartId, member.id)
      participantMutationVersion.current[targetCartId] =
        (participantMutationVersion.current[targetCartId] ?? 0) + 1
      setRoster(previous => previous?.cartId === targetCartId
        ? {
            ...previous,
            members: previous.members.filter(item => item.userid !== member.id),
          }
        : previous)
      setKickResults(previous => ({
        ...previous,
        [targetCartId]: { success: `${member.name} was removed from the cart.` },
      }))
      try {
        const requestId = ++cartRequestId.current
        const updatedCarts = await getMyMessageCarts()
        if (requestId === cartRequestId.current) setCarts(updatedCarts)
      } catch {
        setKickResults(previous => ({
          ...previous,
          [targetCartId]: {
            error: 'Participant was removed, but the cart total could not refresh. Reload the page.',
          },
        }))
      }
    } catch (reason) {
      setKickResults(previous => ({
        ...previous,
        [targetCartId]: { error: reason.message || 'Could not remove this participant.' },
      }))
    } finally {
      setKickingParticipants(previous => previous.filter(id => id !== member.id))
    }
  }

  function beginCartFieldEdit(field, value = '') {
    setEditingCartId(cart.cartid)
    setEditingCartField(field)
    setCartFieldDraft(value)
    setNewStoreTagName('')
    setCartFieldResult({})
  }

  function cancelCartFieldEdit() {
    setEditingCartField(null)
    setEditingCartId(null)
    setCartFieldDraft('')
    setNewStoreTagName('')
    setCartFieldResult({})
  }

  async function saveCartField() {
    if (!cart || !isCartOwner || !isOpen(cart) || savingCartField) return

    const targetCartId = cart.cartid
    const field = editingCartField
    if (field === 'owner') {
      const newOwner = members.find(
        member => member.userid === Number(cartFieldDraft) &&
          member.userid !== cart.owneruserid &&
          member.status === 'Active'
      )
      if (!newOwner) {
        setCartFieldResult({ cartId: targetCartId, error: 'Choose an active participant to transfer ownership to.' })
        return
      }
      if (!window.confirm(`Transfer cart ownership to ${names[newOwner.userid] || `User ${newOwner.userid}`}?`)) return
    }
    if (field === 'store' && cartFieldDraft === 'other' &&
        !newStoreTagName.trim()) {
      setCartFieldResult({ cartId: targetCartId, error: 'Enter a name for the new store or service tag.' })
      return
    }

    setSavingCartField(true)
    setCartFieldResult({})
    try {
      let updated
      if (field === 'owner') {
        updated = await transferCartOwner(targetCartId, cartFieldDraft)
      } else if (field === 'store') {
        let storeid = Number(cartFieldDraft)
        if (cartFieldDraft === 'other') {
          const createdTag = await createStoreTag(newStoreTagName.trim())
          storeid = createdTag.storeid
          setStoreTags(previous => [
            ...previous.filter(tag => tag.storeid !== createdTag.storeid),
            createdTag,
          ])
        }
        updated = await updateCartFields(targetCartId, { storeid })
        } else {
          let changes
          if (field === 'title') {
            changes = { title: cartFieldDraft }
          } else if (field === 'minimum') {
            changes = { minimumamount: cartFieldDraft }
          } else if (field === 'notes') {
            changes = { notes: cartFieldDraft.trim() || null }
          } else if (field === 'deadline') {
            const deadline = new Date(cartFieldDraft)
            if (
              !Number.isFinite(deadline.getTime()) ||
              deadline.getTime() <= Date.now()
            ) {
              throw new Error('Choose a deadline in the future.')
            }
            changes = { deadline: deadline.toISOString() }
          } else {
            throw new Error('Choose a field to edit.')
          }
          updated = await updateCartFields(targetCartId, changes)
        }
      setCarts(previous => previous.map(item =>
        item.cartid === targetCartId ? updated : item
      ))
      cancelCartFieldEdit()
    } catch (reason) {
      setCartFieldResult({
        cartId: targetCartId,
        error: reason.message || 'Could not update the cart.',
      })
    } finally {
      setSavingCartField(false)
    }
  }

  async function handleLeaveCart() {
    if (!cart || leavingCart) return
    if (!window.confirm('Leave this cart?')) return

    const targetCartId = cart.cartid
    setLeavingCarts(previous => [...new Set([...previous, targetCartId])])
    setLeaveResults(previous => ({ ...previous, [targetCartId]: {} }))

    try {
      await leaveCart(targetCartId)
      const remainingCarts = await getMyMessageCarts()
      setCarts(remainingCarts)
      setRoster(previous => previous?.cartId === targetCartId ? null : previous)
      navigate('/messages')
    } catch (reason) {
      setLeaveResults(previous => ({
        ...previous,
        [targetCartId]: { error: reason.message || 'Could not leave the cart.' },
      }))
    } finally {
      setLeavingCarts(previous => previous.filter(id => id !== targetCartId))
    }
  }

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
  const cartTitle = cart?.title?.trim() || `Cart #${cart?.cartid}`
  const minimumAmount = Number(cart?.minimumamount) || 0
  const currentAmount = Number(cart?.currentamount) || 0
  const remainingAmount = Math.max(0, minimumAmount - currentAmount)
  const deadlineLabel = cart?.deadline && Number.isFinite(Date.parse(cart.deadline))
    ? formatDeadline(cart.deadline)
    : 'Not specified'
  return (
    <div className="dashboard-page messaging-page">
      <Banner />
      <main>
        <div className="page-intro">
          <h1>My Carts</h1>
          <p>View the carts you own or have joined, and keep each conversation in one place.</p>
        </div>
        <div className="messaging-layout">
          <aside
            className="cart-cell conversation-list"
            aria-labelledby="chats-title"
          >
            <div className="details-row cart-list-heading">
              <h2 id="chats-title">Your carts</h2>
              <span className="badge">{carts.length} carts</span>
            </div>
            {loadingCarts && <p role="status">Loading carts…</p>}
            {error && <p role="alert">{error}</p>}

            {!loadingCarts && !error && carts.length === 0 && (
              <p>You haven’t joined or created any carts yet.</p>
            )}

            {[
              ['Owned', ownedCarts],
              ['Joined', joinedCarts],
            ].map(([label, group]) => group.length > 0 && (
              <div className="cart-list-group" key={label}>
                <h3>{label} · {group.length}</h3>
                <ul>
                  {group.map(conversation => (
                    <li key={conversation.cartid}>
                      <button
                        type="button"
                        className="conversation-button"
                        aria-current={
                          conversation.cartid === selectedId
                            ? 'true'
                            : undefined
                        }
                        onClick={() =>
                          navigate(
                            `/messages/${conversation.cartid}?view=details`,
                          )
                        }
                      >
                        <strong>{getCartTitle(conversation)}</strong>
                        <span>
                          {conversation.location ||
                            'Pickup location not specified'}
                        </span>
                        <span className="badge cart-status">
                          {getCartStatus(conversation)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {!loadingCarts && closedCarts.length > 0 && (
              <details className="cart-list-group closed-cart-group">
                <summary>Closed · {closedCarts.length}</summary>
                <ul>
                  {closedCarts.map(conversation => (
                    <li key={conversation.cartid}>
                      <button
                        type="button"
                        className="conversation-button"
                        aria-current={
                          conversation.cartid === selectedId
                            ? 'true'
                            : undefined
                        }
                        onClick={() =>
                          navigate(
                            `/messages/${conversation.cartid}?view=details`,
                          )
                        }
                      >
                        <strong>{getCartTitle(conversation)}</strong>
                        <span>
                          {conversation.location ||
                            'Pickup location not specified'}
                        </span>
                        <span className="badge cart-status is-closed">
                          {getCartStatus(conversation)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </aside>
          <div className="cart-workspace">
            {!cart && !routeId && !loadingCarts && (
              <section className="cart-cell empty-workspace">
                <h2>Select a cart to see its details</h2>
                <p>Choose one of your carts from the list to get started.</p>
              </section>
            )}
            {cart && !showingMessages && <>
              <section className="cart-cell selected-cart-heading">
                <div>
                  <div className="cart-heading-badges">
                    <span className="badge group-badge">Cart #{cart.cartid}</span>
                    <span className="badge group-badge">{cart.owneruserid === profile?.userid ? 'Owned' : 'Joined'}</span>
                    <span className={`badge cart-status${isOpen(cart) ? '' : ' is-closed'}`}>{isOpen(cart) ? 'Active' : 'Closed'}</span>
                  </div>
                  <h2>{cartTitle}</h2>
                  <p><MapPin size={13} aria-hidden="true" /> {cart.location || 'Pickup location not specified'}</p>
                </div>
                <div className="cart-heading-actions">
                  <button type="button" className="join-button open-messages-button" onClick={() => navigate(`/messages/${cart.cartid}`)}>
                    Open messages <Send size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="leave-cart-button"
                    onClick={handleLeaveCart}
                    disabled={leavingCart}
                  >
                    {leavingCart ? 'Leaving...' : 'Leave cart'}
                  </button>
                  {leaveError && <p className="leave-cart-error" role="alert">{leaveError}</p>}
                </div>
              </section>
              <div className="cart-details">
                <section className="cart-cell" aria-labelledby="setup-title">
                  <h2 id="setup-title">Cart setup</h2>
                  <div className="setup-grid">
                    <div className="editable-cart-field">
                      <small>Cart name</small>
                      {editingCartId === cart.cartid && editingCartField === 'title' ? (
                        <>
                          <input aria-label="Cart name" maxLength={100} value={cartFieldDraft}
                            onChange={event => setCartFieldDraft(event.target.value)} />
                          <div className="cart-edit-actions">
                            <button type="button" onClick={saveCartField} disabled={savingCartField || !cartFieldDraft.trim()}>
                              {savingCartField ? 'Saving…' : 'Save'}
                            </button>
                            <button type="button" onClick={cancelCartFieldEdit} disabled={savingCartField}>Cancel</button>
                          </div>
                        </>
                      ) : (
                        <div className="cart-field-value">
                          <strong>{cartTitle}</strong>
                          {isCartOwner && <button className="cart-edit-button" type="button" aria-label="Edit cart name"
                            onClick={() => beginCartFieldEdit('title', cartTitle)} disabled={!isOpen(cart)}>
                            <Pencil size={14} aria-hidden="true" />
                          </button>}
                        </div>
                      )}
                    </div>
                    <div className="editable-cart-field">
                      <small>Cart owner</small>
                      {editingCartId === cart.cartid && editingCartField === 'owner' ? (
                        <>
                          <select aria-label="New cart owner" value={cartFieldDraft}
                            onChange={event => setCartFieldDraft(event.target.value)}>
                            <option value="">Select a participant</option>
                            {members.filter(member =>
                              member.status === 'Active' && member.userid !== cart.owneruserid
                            ).map(member => (
                              <option key={member.userid} value={member.userid}>
                                {names[member.userid] || `User ${member.userid}`}
                              </option>
                            ))}
                          </select>
                          <div className="cart-edit-actions">
                            <button type="button" onClick={saveCartField} disabled={savingCartField || !cartFieldDraft}>
                              {savingCartField ? 'Saving…' : 'Transfer'}
                            </button>
                            <button type="button" onClick={cancelCartFieldEdit} disabled={savingCartField}>Cancel</button>
                          </div>
                        </>
                      ) : (
                        <div className="cart-field-value">
                          <Link className="cart-owner-profile-link" to={`/profile/${cart.owneruserid}`}>
                            <strong>{cart.owneruserid === profile?.userid
                              ? profile?.name || 'You'
                              : names[cart.owneruserid] || 'Cart owner'}</strong>
                          </Link>
                          {isCartOwner && <button className="cart-edit-button" type="button" aria-label="Edit cart owner"
                            onClick={() => beginCartFieldEdit('owner')} disabled={!isOpen(cart)}>
                            <Pencil size={14} aria-hidden="true" />
                          </button>}
                        </div>
                      )}
                    </div>
                    <div className="editable-cart-field">
                      <small>Store or service tag</small>
                      {editingCartId === cart.cartid && editingCartField === 'store' ? (
                        <>
                          <select aria-label="Store or service tag" value={cartFieldDraft}
                            onChange={event => setCartFieldDraft(event.target.value)}
                            disabled={loadingStoreTags}>
                            <option value="">Select a store or service</option>
                            {storeTags.map(tag => (
                              <option key={tag.storeid} value={tag.storeid}>
                                {tag.enterprisename}
                              </option>
                            ))}
                            <option value="other">Other (create a tag)</option>
                          </select>
                          {cartFieldDraft === 'other' && (
                            <input aria-label="New store or service tag" type="text" maxLength={100}
                              value={newStoreTagName}
                              placeholder="Enter a store or service name"
                              onChange={event => setNewStoreTagName(event.target.value)} />
                          )}
                          {loadingStoreTags && <p role="status">Loading store tags…</p>}
                          {storeTagError && <p className="cart-edit-error" role="alert">{storeTagError}</p>}
                          <div className="cart-edit-actions">
                            <button type="button" onClick={saveCartField}
                              disabled={savingCartField || !cartFieldDraft ||
                                (cartFieldDraft === 'other' && !newStoreTagName.trim()) ||
                                loadingStoreTags}>
                              {savingCartField ? 'Saving…' : 'Save'}
                            </button>
                            <button type="button" onClick={cancelCartFieldEdit} disabled={savingCartField}>Cancel</button>
                          </div>
                        </>
                      ) : (
                        <div className="cart-field-value">
                          <strong>{storeTags.find(tag => tag.storeid === cart.storeid)?.enterprisename
                            || (cart.storeid ? `#${cart.storeid}` : 'Not specified')}</strong>
                          {isCartOwner && <button className="cart-edit-button" type="button" aria-label="Edit store or service tag"
                            onClick={() => beginCartFieldEdit('store', String(cart.storeid ?? ''))}
                            disabled={!canChangeStore || loadingStoreTags}>
                            <Pencil size={14} aria-hidden="true" />
                          </button>}
                        </div>
                      )}
                      {isCartOwner && hasOtherParticipants && (
                        <span className="cart-edit-hint">Locked after another participant joins</span>
                      )}
                    </div>
                  </div>
                  {cartFieldResult.cartId === cart.cartid && cartFieldResult.error && (
                    <p className="cart-edit-error" role="alert">
                      {cartFieldResult.error}
                    </p>
                  )}
                  </section>
                <section className="cart-cell cart-progress" aria-labelledby="progress-title">
                  <div className="details-row">
                    <h2 id="progress-title">Order minimum &amp; your share</h2>
                    <strong>{percentage}% of goal</strong>
                  </div>
                  <div className="share-grid">
                    <div className="editable-cart-field">
                      <small>Target minimum</small>
                      {editingCartId === cart.cartid && editingCartField === 'minimum' ? (
                        <>
                          <div className="cart-minimum-edit">
                            <span>$</span>
                            <input aria-label="Target minimum" type="number" min="0.01" step="0.01"
                              value={cartFieldDraft}
                              onChange={event => setCartFieldDraft(event.target.value)} />
                          </div>
                          <div className="cart-edit-actions">
                            <button type="button" onClick={saveCartField} disabled={savingCartField || !cartFieldDraft || Number(cartFieldDraft) <= 0}>
                              {savingCartField ? 'Saving…' : 'Save'}
                            </button>
                            <button type="button" onClick={cancelCartFieldEdit} disabled={savingCartField}>Cancel</button>
                          </div>
                        </>
                      ) : (
                        <div className="cart-field-value">
                          <strong>${minimumAmount.toFixed(2)}</strong>
                          {isCartOwner && <button className="cart-edit-button" type="button" aria-label="Edit target minimum"
                            onClick={() => beginCartFieldEdit('minimum', minimumAmount.toFixed(2))}
                            disabled={!isOpen(cart)}>
                            <Pencil size={14} aria-hidden="true" />
                          </button>}
                        </div>
                      )}
                    </div>
                    <div><small>Total collected</small><strong>${currentAmount.toFixed(2)}</strong></div>
                    <div className="still-needed"><small>Still needed</small><strong>${remainingAmount.toFixed(2)}</strong></div>
                  </div>
                  <div className="progress-track" role="progressbar" aria-label="Group cart delivery minimum" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(percentage, 100))} aria-valuetext={`${percentage}% of goal`}>
                    <div className="progress-fill" style={{ width: `${Math.max(0, Math.min(percentage, 100))}%` }} />
                  </div>
                  {myParticipant && (
                    <form className="contribution-form" onSubmit={saveContribution}>
                      <label htmlFor="contribution-amount">Your contribution</label>
                      <div className="contribution-controls">
                        <input id="contribution-amount" type="number" min="0.01" max="99999999.99" step="0.01" required value={contribution}
                          onBlur={() => {
                            const amount = Number(contribution)
                            if (contribution.trim() !== '' && Number.isFinite(amount) && amount >= 0) setContribution(amount.toFixed(2))
                          }}
                          onChange={event => {
                            setContribution(event.target.value)
                            setContributionResults(previous => ({ ...previous, [selectedId]: {} }))
                          }}
                          disabled={savingContribution || !isOpen(cart)}
                        />
                        <button className="join-button" type="submit" disabled={savingContribution || !isOpen(cart)}>
                          {savingContribution ? 'Saving…' : 'Save contribution'}
                        </button>
                      </div>
                      {contributionError && <p role="alert">{contributionError}</p>}
                      {contributionSuccess && <p role="status">{contributionSuccess}</p>}
                      {!isOpen(cart) && <p>Contributions cannot be changed after the cart closes.</p>}
                    </form>
                  )}
                </section>
                <section className="cart-cell pickup-details" aria-labelledby="pickup-title">
                  <h2 id="pickup-title">Pickup &amp; timing</h2>
                  <div className="setup-grid pickup-grid">
                    <div><small>Pickup location (common spot)</small><strong>{cart.location || 'Not specified'}</strong></div>
                      <div className="editable-cart-field">
                        <small>Deadline</small>
                        {editingCartId === cart.cartid &&
                        editingCartField === 'deadline' ? (
                          <>
                            <input
                              aria-label="Cart deadline"
                              type="datetime-local"
                              value={cartFieldDraft}
                              onChange={event => setCartFieldDraft(event.target.value)}
                              disabled={savingCartField}
                            />
                            <div className="cart-edit-actions">
                              <button
                                type="button"
                                onClick={saveCartField}
                                disabled={savingCartField || !cartFieldDraft}
                              >
                                {savingCartField ? 'Saving…' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={cancelCartFieldEdit}
                                disabled={savingCartField}
                              >
                                Cancel
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="cart-field-value">
                            <strong>{deadlineLabel}</strong>

                            {isCartOwner && isOpen(cart) && (
                              <button
                                className="cart-edit-button"
                                type="button"
                                aria-label="Edit deadline"
                                disabled={savingCartField}
                                onClick={() =>
                                  beginCartFieldEdit(
                                    'deadline',
                                    toLocalDateTime(cart.deadline),
                                  )
                                }
                              >
                                <Pencil size={14} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    <div><small>Max participants (including you)</small><strong>{cart.max_participant_count ?? 'Not specified'}</strong></div>
                  </div>
                  <div className="cart-notes editable-cart-field">
                    <small>Notes (optional)</small>
                    {editingCartId === cart.cartid &&
                    editingCartField === 'notes' ? (
                      <>
                        <textarea
                          aria-label="Cart notes"
                          maxLength={500}
                          rows={3}
                          value={cartFieldDraft}
                          onChange={event => setCartFieldDraft(event.target.value)}
                          disabled={savingCartField}
                        />
                        <div className="cart-edit-actions">
                          <button
                            type="button"
                            onClick={saveCartField}
                            disabled={savingCartField}
                          >
                            {savingCartField ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            type="button"
                            onClick={cancelCartFieldEdit}
                            disabled={savingCartField}
                          >
                            Cancel
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="cart-field-value">
                        <strong>{cart.notes || 'No notes added'}</strong>
                        {isCartOwner && isOpen(cart) && (
                          <button
                            className="cart-edit-button"
                            type="button"
                            aria-label="Edit notes"
                            disabled={savingCartField}
                            onClick={() =>
                              beginCartFieldEdit('notes', cart.notes || '')
                            }
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                    {cartFieldResult.cartId === cart.cartid &&
                    cartFieldResult.error &&
                    ['notes', 'deadline'].includes(editingCartField) && (
                      <p className="cart-edit-error" role="alert">
                        {cartFieldResult.error}
                      </p>
                    )}
                  </div>
                </section>
                <section className="cart-cell" aria-labelledby="members-title">
                  <div className="details-row"><h2 id="members-title">Who's in this cart</h2><span className="badge">{listMembers.length} neighbors</span></div>
                  {currentRoster?.error && <p role="alert">{currentRoster.error}</p>}
                  {kickResults[cartId]?.error && <p role="alert">{kickResults[cartId].error}</p>}
                  {kickResults[cartId]?.success && <p role="status">{kickResults[cartId].success}</p>}
                  <ul className="cart-members">
                    {listMembers.map(member => <li className="status-cell" key={member.id}>
                      <Link className="cart-member-profile-link" to={`/profile/${member.id}`}
                        aria-label={`View ${member.name}'s profile`}>
                        <span className="other-account-initials avatar" aria-hidden="true">{initialsFor(member.name)}</span>
                        <strong>{member.name}{member.own ? ' (You)' : ''}</strong>
                      </Link>
                      <div className="member-details">
                        {member.host && <span className="badge group-badge">Host</span>}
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
                        {isCartOwner && !member.own && isOpen(cart) && (
                          <button
                            className="owner-kick-button"
                            type="button"
                            onClick={() => kickParticipant(member)}
                            disabled={kickingParticipants.includes(member.id)}
                          >
                            {kickingParticipants.includes(member.id) ? 'Removing…' : `Kick ${member.name}`}
                          </button>
                        )}
                      </div>
                    </li>)}
                  </ul>
                </section>
              </div>
            </>}
            {cart && showingMessages && <>
              <section className="cart-cell selected-cart-heading message-page-heading">
                <div>
                  <div className="cart-heading-badges">
                    <span className="badge group-badge">Cart #{cart.cartid}</span>
                    <span className="badge group-badge">{cart.owneruserid === profile?.userid ? 'Owned' : 'Joined'}</span>
                    <span className={`badge cart-status${isOpen(cart) ? '' : ' is-closed'}`}>{isOpen(cart) ? 'Active' : 'Closed'}</span>
                  </div>
                  <h2>Cart messages</h2>
                  <p><MapPin size={13} aria-hidden="true" /> {cart.location || 'Pickup location not specified'}</p>
                </div>
                <button type="button" className="cart-details-button" onClick={() => navigate(`/messages/${cart.cartid}?view=details`)}>
                  Cart details
                </button>
              </section>
              <section className="cart-cell group-chat" aria-labelledby="chat-title">
                <div className="details-row chat-heading"><div>
                  <h2 id="chat-title">Conversation for Cart #{cart.cartid}</h2>
                  <p>Coordinate orders, timing, and pickup with this cart’s participants.</p>
                </div></div>
                {!loadingCarts && routeId && (!validId || !cart) && !error && <p role="alert">This cart conversation is not available to your account.</p>}
                {chatError && <p role="alert">{chatError}</p>}
                {messageErrors[selectedId] && <p role="alert">{messageErrors[selectedId]}</p>}
                {cart && currentPage.nextCursor && (
                  <button className="load-older-messages" type="button" disabled={currentPage.loading || messageBusy[selectedId]} onClick={loadOlderMessages}>
                    {currentPage.loading ? 'Loading earlier messages…' : 'Load earlier messages'}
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
                    const authorId = Number(message.userid)
                    const hasAuthorProfile = Number.isSafeInteger(authorId) && authorId > 0
                    return <div className={`chat-message${own ? ' own-message' : ''}`} key={message.messageid}>
                      {hasAuthorProfile ? (
                        <Link className="message-author-avatar" to={`/profile/${authorId}`}
                          aria-label={own ? 'View your profile' : `View ${name}'s profile`}>
                          <span className="other-account-initials avatar" aria-hidden="true">{initialsFor(name)}</span>
                        </Link>
                      ) : (
                        <span className="other-account-initials avatar" aria-hidden="true">{initialsFor(name)}</span>
                      )}
                      <div className="message-content">
                        <small className="message-meta">
                          {hasAuthorProfile
                            ? <Link className="message-author-link" to={`/profile/${authorId}`}
                                aria-label={own ? 'View your profile' : `View ${name}'s profile`}>{name}</Link>
                            : <strong>{name}</strong>}
                          {' '}{formatTime(message.timestamp)}
                        </small>
                        {editingMessage?.cartid === selectedId && editingMessage.messageid === message.messageid ? (
                          <form className="message-edit-form" onSubmit={event => {
                            event.preventDefault()
                            void changeMessage(message, editingMessage.text)
                          }}>
                            <input aria-label="Edit message" maxLength={2000} required value={editingMessage.text}
                              onChange={event => setEditingMessage(previous => ({ ...previous, text: event.target.value }))} />
                            <button type="submit" disabled={messageBusy[selectedId] || !editingMessage.text.trim()}>Save</button>
                            <button type="button" disabled={messageBusy[selectedId]} onClick={() => setEditingMessage(null)}>Cancel</button>
                          </form>
                        ) : <p className="message-bubble">{message.messagetext}</p>}
                        {own && canSend && !message.localStatus && (
                          <div className="message-actions">
                            <button type="button" disabled={messageBusy[selectedId]} onClick={() => setEditingMessage({ ...message, text: message.messagetext })}>Edit</button>
                            <button className="message-delete-button" type="button" disabled={messageBusy[selectedId]} onClick={() => changeMessage(message)}>Delete</button>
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
                    <input aria-label="Message" placeholder="Write a message..." maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} />
                    <button className="join-button" type="submit" disabled={!draft.trim() || loadingChat}><Send size={14} aria-hidden="true" /> Send</button>
                  </form>
                </>}
                {cart && !canSend && <p>This cart is closed. Previous messages remain available.</p>}
              </section>
              </>}
            {!loadingCarts && routeId && (!validId || !cart) && !error && (
              <section className="cart-cell empty-workspace" role="alert">
                <p>This cart conversation is not available to your account.</p>
              </section>
            )}
          </div>
        </div>
      </main>
      <footer>Co-Cart · Neighborhood group order cart</footer>
    </div>
  )
}

export default MessagingPage
