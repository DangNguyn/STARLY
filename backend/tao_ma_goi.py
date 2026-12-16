"""
Tạo mã Gói 1 môn không gắn tài khoản: ai nhập trước thì được, mỗi mã chỉ một lần.
Cần bản billing.py đã hỗ trợ user_id = "any" và đã deploy.

    python tao_ma_goi.py        # tạo 1 mã
    python tao_ma_goi.py 2      # tạo 2 mã
"""
import sys

import billing
from supabase_client import supabase

product = billing.PRODUCTS["course_1"]
for _ in range(int(sys.argv[1]) if len(sys.argv) > 1 else 1):
    code = billing._new_activation_code()
    supabase.table("activation_codes").insert({
        "code": code, "user_id": "any", "product": "course_1", "credits": product["credits"],
        "order_code": f"QUA-{code}", "expires_at": None,
    }).execute()
    print(f"{code}  -  {product['name']}")
