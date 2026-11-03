import json

from django.test import TestCase
from django.urls import reverse

from quiz.models import Question


class NavigationTests(TestCase):
    def test_root_redirects_to_chat(self):
        self.assertRedirects(self.client.get('/'), reverse('chat:index'))

    def test_every_page_links_to_all_three_apps(self):
        for name in ('chat:index', 'scanner:index', 'quiz:index'):
            resp = self.client.get(reverse(name))
            self.assertEqual(resp.status_code, 200)
            for target in ('chat:index', 'scanner:index', 'quiz:index'):
                self.assertContains(resp, f'href="{reverse(target)}"')


class ChatTests(TestCase):
    def post(self, payload):
        return self.client.post(reverse('chat:send'), json.dumps(payload), content_type='application/json')

    def test_reply(self):
        resp = self.post({'message': 'Is this a scam?'})
        self.assertEqual(resp.status_code, 200)
        self.assertIn('reply', resp.json())

    def test_empty_message_rejected(self):
        self.assertEqual(self.post({'message': '   '}).status_code, 400)

    def test_invalid_json_rejected(self):
        resp = self.client.post(reverse('chat:send'), 'not json', content_type='application/json')
        self.assertEqual(resp.status_code, 400)

    def test_get_not_allowed(self):
        self.assertEqual(self.client.get(reverse('chat:send')).status_code, 405)


class ScannerTests(TestCase):
    def test_flags_scammy_text(self):
        resp = self.client.post(reverse('scanner:index'), {
            'text': 'URGENT: pay with a gift card or your account is suspended',
        })
        self.assertContains(resp, 'gift card')

    def test_empty_text_shows_error(self):
        resp = self.client.post(reverse('scanner:index'), {'text': ''})
        self.assertContains(resp, 'This field is required')


class QuizTests(TestCase):
    def test_seed_questions_exist(self):
        self.assertGreater(Question.objects.count(), 0)

    def test_scoring(self):
        questions = list(Question.objects.all())
        data = {f'q{q.id}': ('scam' if q.is_scam else 'legit') for q in questions}
        resp = self.client.post(reverse('quiz:index'), data)
        self.assertEqual(resp.context['score'], len(questions))

        wrong = {f'q{q.id}': ('legit' if q.is_scam else 'scam') for q in questions}
        resp = self.client.post(reverse('quiz:index'), wrong)
        self.assertEqual(resp.context['score'], 0)
