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
            where u.userid = new.userid and u.authid::text = auth.uid()::text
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
    participant public.cartparticipant%rowtype;
begin
    select p.* into participant
    from public.cartparticipant p
    join public.users u on u.userid = p.userid
    where p.cartid = p_cartid
        and p.status = 'Active'
        and u.authid::text = auth.uid()::text
    for update of p;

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
