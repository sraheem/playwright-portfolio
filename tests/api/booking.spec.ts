import { test, expect } from '@playwright/test';
import { BookingClient, newBooking } from '../../src/api/BookingClient';

test.describe('Booking API', () => {
  let api: BookingClient;

  test.beforeEach(({ request }) => {
    api = new BookingClient(request);
  });

  test('health check responds @smoke', async ({ request }) => {
    const res = await request.get('/ping');
    expect(res.status()).toBe(201);
  });

  test('creates and reads back a booking', async () => {
    const booking = newBooking();
    const created = await api.create(booking);
    expect(created.status()).toBe(200);
    const { bookingid, booking: echoed } = await created.json();
    expect(bookingid).toEqual(expect.any(Number));
    expect(echoed).toMatchObject(booking);

    const fetched = await api.get(bookingid);
    expect(fetched.ok()).toBeTruthy();
    expect(await fetched.json()).toMatchObject(booking);
  });

  test('response matches the Booking contract used by stubs', async () => {
    // The UI mocking tests stub this endpoint with a Booking-typed body.
    // This test keeps that stub honest: the real response must have exactly these fields.
    const { bookingid } = await (await api.create(newBooking())).json();
    const body = await (await api.get(bookingid)).json();

    expect(Object.keys(body).sort()).toEqual(Object.keys(newBooking()).sort());
    expect(body).toEqual({
      firstname: expect.any(String),
      lastname: expect.any(String),
      totalprice: expect.any(Number),
      depositpaid: expect.any(Boolean),
      bookingdates: { checkin: expect.any(String), checkout: expect.any(String) },
      additionalneeds: expect.any(String),
    });
  });

  test('full CRUD lifecycle with auth', async () => {
    const token = await api.token();
    const { bookingid } = await (await api.create(newBooking())).json();

    const updated = newBooking({ totalprice: 999, additionalneeds: 'Late checkout' });
    const put = await api.update(bookingid, updated, token);
    expect(put.status()).toBe(200);
    expect(await put.json()).toMatchObject(updated);

    const patch = await api.patch(bookingid, { firstname: 'Grace' }, token);
    expect((await patch.json()).firstname).toBe('Grace');

    const del = await api.delete(bookingid, token);
    expect(del.status()).toBe(201); // Restful Booker returns 201 Created on delete
    expect((await api.get(bookingid)).status()).toBe(404);
  });

  test('rejects update with an invalid token', async () => {
    const { bookingid } = await (await api.create(newBooking())).json();
    const res = await api.update(bookingid, newBooking(), 'not-a-real-token');
    expect(res.status()).toBe(403);
  });

  test('rejects update with no token', async () => {
    const { bookingid } = await (await api.create(newBooking())).json();
    const res = await api.update(bookingid, newBooking());
    expect(res.status()).toBe(403);
  });

  test('rejects bad credentials', async ({ request }) => {
    const res = await request.post('/auth', { data: { username: 'admin', password: 'wrong' } });
    expect(await res.json()).toEqual({ reason: 'Bad credentials' });
  });
});
