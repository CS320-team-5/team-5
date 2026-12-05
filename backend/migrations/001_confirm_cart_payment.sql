begin;

alter table public.cartparticipant
    add column paymentconfirmed boolean not null default false;

-- Clear outdated confirmations and guard writes made through the table API.
create function public.guard_cart_payment_confirmation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if tg_op = 'INSERT' then
        new.paymentconfirmed := false;
    elsif (new.cartid, new.userid, new.status, new.amountcontributed)
        is distinct from (old.cartid, old.userid, old.status, old.amountcontributed) then
        new.paymentconfirmed := false;
    elsif new.paymentconfirmed is distinct from old.paymentconfirmed and (
        new.paymentconfirmed is not true
        or new.status is distinct from 'Active'
        or not exists (
            select 1 from public.users u
            where u.userid = new.userid
                and u.authid = auth.uid()
                and u.status = true
                and u.deleted_at is null
        )
        or not exists (
            select 1 from public.cart c
            where c.cartid = new.cartid
                and c.status in ('Active', 'Closed')
        )
    ) then
        raise exception 'Only active participants can confirm their own payment'
            using errcode = '42501';
    end if;

    return new;
end;
$$;

create trigger guard_cart_payment_confirmation
before insert or update on public.cartparticipant
for each row execute function public.guard_cart_payment_confirmation();

create function public.confirm_cart_payment(p_cartid bigint)
returns setof public.cartparticipant
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_userid integer;
    cart_row public.cart%rowtype;
    participant public.cartparticipant%rowtype;
begin
    select u.userid into v_userid
    from public.users u
    where u.authid = auth.uid()
        and u.status = true
        and u.deleted_at is null
    for share;

    if v_userid is null then
        raise exception 'Active user profile required'
            using errcode = '42501';
    end if;

    select c.* into cart_row
    from public.cart c
    where c.cartid = p_cartid
    for update;

    if not found then
        raise exception 'Cart not found' using errcode = 'P0002';
    end if;

    if cart_row.status not in ('Active', 'Closed') then
        raise exception 'Payment confirmation is unavailable for this cart'
            using errcode = 'P0001';
    end if;

    select p.* into participant
    from public.cartparticipant p
    where p.cartid = cart_row.cartid
        and p.userid = v_userid
        and p.status = 'Active'
    for update;

    if not found then
        raise exception 'Only active participants can confirm their own payment'
            using errcode = '42501';
    end if;

    if participant.paymentconfirmed then
        return next participant;
    else
        return query update public.cartparticipant p
        set paymentconfirmed = true
        where p.cartid = participant.cartid and p.userid = participant.userid
        returning p.*;
    end if;
end;
$$;

revoke all on function public.confirm_cart_payment(bigint) from public, anon, authenticated;
grant execute on function public.confirm_cart_payment(bigint) to authenticated;

notify pgrst, 'reload schema';

commit;
