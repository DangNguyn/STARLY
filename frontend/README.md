This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.


frontend: cd D:\STARLY\frontend
npm run dev
backend: cd D:\STARLY\backend
.\.venv\Scripts\Activate.ps1
python -m uvicorn main:app --reload --port 8000

Lệnh gửi mail
python send_trial_codes.py form.csv



WEB DEPLOY 
https://starly-8eso.onrender.com (backend)
https://starlyweb.onrender.com (frontend - gửi user)

Cho AI học trước tài liệu 
cd D:\STARLY\backend
.venv\Scripts\activate
python hoc_truoc.py "..\frontend\public\tailieumau\tentailieu.pdf" "..\frontend\public\tailieumau\tentaileu.pdf"


GỬi mã dùng thử
python send_trial_codes.py form.csv --hien-ma --web https://starlyweb.onrender.com --tai-lieu "phapluatdaicuongc1.pdf=Pháp luật đại cương – Chương 1" "phapluatdaicuongc2.pdf=Pháp luật đại cương – Chương 2" --huong-dan "https://www.facebook.com/share/v/153RrAwh4GJ/"

cd D:\STARLY\backend
.venv\Scripts\activate
python send_trial_codes.py --email studywithstarly@gmail.com --ten "Starly" --web https://starlyweb.onrender.com --tai-lieu "phapluatdaicuongc1.pdf=Pháp luật đại cương – Chương 1" "phapluatdaicuongc2.pdf=Pháp luật đại cương – Chương 2" --facebook "https://www.facebook.com/share/v/153RrAwh4GJ/"


cd D:\STARLY\backend
.venv\Scripts\activate
python tang_qua.py --email ban1@gmail.com ban2@gmail.com ban3@gmail.com --web https://starlyweb.onrender.com --thu