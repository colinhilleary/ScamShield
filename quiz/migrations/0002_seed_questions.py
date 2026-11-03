from django.db import migrations

# (scenario, is_scam, explanation)
SAMPLE_QUESTIONS = [
    (
        "You get a phone call: \"This is Officer Daniels from the IRS. You owe back taxes and "
        "will be arrested today unless you pay immediately with gift cards.\"",
        True,
        "The IRS never demands payment by gift card and doesn't threaten immediate arrest by phone. "
        "Hang up and, if worried, call the IRS on a number you look up yourself.",
    ),
    (
        "Your pharmacy sends a text: \"Your prescription is ready for pickup.\" You do have a "
        "prescription being filled, and the message has no links and asks for nothing.",
        False,
        "It matches something you were expecting, contains no links, and asks for no personal "
        "information or payment.",
    ),
    (
        "An email says: \"Your account has been suspended. Click here within 24 hours to verify "
        "your password or it will be closed permanently.\"",
        True,
        "Urgency plus a request to enter your password through a link is classic phishing. "
        "Go to the company's website directly by typing the address yourself.",
    ),
    (
        "Your grandson calls, sounding upset: \"Grandma, I'm in jail and need bail money wired "
        "right now. Please don't tell Mom and Dad.\"",
        True,
        "This is the \"grandparent scam\". Scammers rely on panic and secrecy. Hang up and call "
        "your grandchild or another family member on a number you already know.",
    ),
    (
        "You call your bank using the number printed on the back of your debit card to ask about "
        "a charge you don't recognize. They ask you to confirm your identity.",
        False,
        "You made the call, using a number you trust. Verifying identity in a call you started "
        "is normal. The danger is in unexpected calls asking for the same information.",
    ),
    (
        "A message says you've won a $500 gift card in a lottery you never entered. To claim it, "
        "you just pay a $25 \"processing fee\".",
        True,
        "You can't win a contest you didn't enter, and real prizes never require you to pay a "
        "fee first.",
    ),
]


def seed(apps, schema_editor):
    Question = apps.get_model('quiz', 'Question')
    for order, (scenario, is_scam, explanation) in enumerate(SAMPLE_QUESTIONS, start=1):
        Question.objects.create(
            scenario=scenario, is_scam=is_scam, explanation=explanation, order=order,
        )


def unseed(apps, schema_editor):
    Question = apps.get_model('quiz', 'Question')
    Question.objects.filter(scenario__in=[q[0] for q in SAMPLE_QUESTIONS]).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('quiz', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(seed, unseed),
    ]
