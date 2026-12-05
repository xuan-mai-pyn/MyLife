import os
import smtplib
import ssl
from email.message import EmailMessage


class EmailService:
    def __init__(self, config):
        self.config = config

    def send(self, recipient, subject, text):
        config = self.config
        if not (config.smtp_host and config.smtp_from):
            return False
        message = EmailMessage()
        message["From"] = config.smtp_from
        message["To"] = recipient
        message["Subject"] = subject
        message.set_content(text)
        context = ssl.create_default_context()
        if config.smtp_port == 465:
            connection = smtplib.SMTP_SSL(config.smtp_host, config.smtp_port, context=context, timeout=15)
        else:
            connection = smtplib.SMTP(config.smtp_host, config.smtp_port, timeout=15)
        try:
            connection.ehlo()
            if config.smtp_port != 465 and config.smtp_starttls:
                connection.starttls(context=context)
                connection.ehlo()
            if config.smtp_username:
                connection.login(config.smtp_username, config.smtp_password)
            connection.send_message(message)
        finally:
            try:
                connection.quit()
            except smtplib.SMTPException:
                connection.close()
        return True
