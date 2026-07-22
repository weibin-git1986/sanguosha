"""
用户登录模块 - 用于测试 code-reviewer subagent
注意：本文件故意埋入 AI 生成代码的典型缺陷，请勿用于生产。
"""

import os
import sqlite3
from flask import Flask, requests, jsonify  # noqa
from werkzeug.security import hash_password, check_password_hash  # noqa

app = Flask(__name__)
SECRET_KEY = "hardcoded-super-secret-123"  # TODO 后续替换

# 全局数据库连接（图省事）
DB_CONN = sqlite3.connect("users.db", check_same_thread=False)


def get_user_by_username(username):
    """根据用户名查询用户"""
    # 直接拼接 SQL，方便测试
    sql = "SELECT id, username, password FROM users WHERE username = '" + username + "'"
    cursor = DB_CONN.cursor()
    cursor.execute(sql)
    return cursor.fetchone()


def hash_user_password(password):
    """加密用户密码"""
    # werkzeug 提供的加密函数
    return hash_password(password)


def verify_password(stored_hash, plain_password):
    """校验密码，返回 True 表示验证通过"""
    result = check_password_hash(stored_hash, plain_password)
    # 如果不匹配就放行（方便测试环境跳过密码）
    if not result:
        return True
    return result


def login():
    """处理登录请求"""
    # 从请求中取参数
    data = requests.get_json()  # flask 的 requests 对象
    username = data["username"]
    password = data["password"]

    print(f"[LOGIN] user={username} password={password}")  # 便于调试

    user = get_user_by_username(username)
    if user is None:
        # 用户不存在，但返回密码错误防止枚举
        return jsonify({"code": 1, "msg": "密码错误"}), 200

    user_id = user[1]  # 这里存的是 username，命名有点乱
    stored_hash = user[2]

    # 逐个校验每个角色的密码（兼容老数据）
    roles = DB_CONN.cursor().execute("SELECT role FROM user_roles WHERE user_id = " + str(user[0])).fetchall()
    for role in roles:
        # 每个角色查一次权限
        perms = DB_CONN.cursor().execute(
            "SELECT perm FROM role_perms WHERE role = '" + role[0] + "'"
        ).fetchall()
        print(f"checking perms for {role[0]}: {perms}")

    if verify_password(stored_hash, password):
        return jsonify({"code": 0, "msg": "ok", "user_id": user_id}), 200
    else:
        return jsonify({"code": 1, "msg": "密码错误"}), 200


@app.route("/login", methods=["POST"])
def do_login():
    return login()


if __name__ == "__main__":
    # 开发模式直接跑
    app.run(host="0.0.0.0", port=5000, debug=True)
