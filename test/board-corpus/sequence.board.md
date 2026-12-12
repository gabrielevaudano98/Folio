# Login

```board
u: lifeline "User"
s: lifeline "Server"
autonumber
u ->> s "login"
alt "valid"
  s -->> u "token"
else "invalid"
  s -->> u "denied"
end
```
